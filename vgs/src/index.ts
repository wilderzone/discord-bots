import { AutocompleteInteraction, ChatInputCommandInteraction, Client, Events, GatewayIntentBits, Message, MessageFlags, Partials } from 'discord.js';
import { VGS, type VGSMatch, type VGSOption } from '@wilderzone/vgs';
import { replyWithAttachments, type VGSFile } from './attachment.ts';
import { registerCommands } from './command.ts';
import { createLogFile, log, LogLevel } from './log.ts';
import { startStatusServer, status } from './status.ts';
import { getUserPack, setUserPack } from './user-packs.ts';
import { replyWithVoiceClip } from './voice-message.ts';

const token = process.env.DISCORD_TOKEN;
if (!token) throw new Error('Discord token not found.');

const cdn = 'https://cdn.wilderzone.org/ta/voicepacks';
const config = 'https://wilderzone.org/vgs/options.json';
const packsConfig = 'https://wilderzone.org/vgs/packs.json';
const site = 'https://wilderzone.org/vgs';
const emoji = '1578909285851594803';
const filter = /\b[av][a-z0-9]{1,4}\b/ig;
const maxAudioClips = 5;
const client = new Client({
	intents: [
		GatewayIntentBits.Guilds,
		GatewayIntentBits.GuildMessages,
		GatewayIntentBits.GuildMessageReactions,
		GatewayIntentBits.MessageContent,
	],
	partials: [
		Partials.Channel,
		Partials.Message,
		Partials.Reaction,
	],
});

let autocompleteLines: Array<VGSAutocompleteLine> = [];
let packs: Array<VGSPack> = [];
let defaultPack = 'SoldierMale02';
let vgs: VGS | undefined;

interface VGSAutocompleteLine {
	code: string;     // "VGS"
	phrase?: string;  // "Shazbot!"
	category: string; // "Global"
	search: string;   // Lowercase text to match against.
}

interface VGSPack {
	name: string;      // "Medium Armor"
	pack: string;      // "SoldierMale02" (the pack's folder on the CDN)
	default?: boolean;
}

function parseMessage(message: string): VGSMatch[] {
	const filtered = message.match(filter) ?? [];
	const matched = filtered.map(match => vgs?.parse(match)).filter(match => !!match);
	return matched;
}

function buildAutocompleteLines(options: Record<string, VGSOption>): Array<VGSAutocompleteLine> {
	return Object.entries(options).flatMap(([code, entry]) => {
		if (entry.type !== 'line') return [];
		const category = options[code.slice(0, -1)]?.name ?? ''; // VGCA → VGC → "Compliment"
		return [{ code, phrase: entry.phrase, category, search: `${code} ${entry.phrase} ${category}`.toLowerCase() }];
	});
}

/** The voice pack a user has chosen, or the default if they haven't chosen one (or it no longer exists). */
function packFor(userId: string): string {
	const chosen = packs.find(pack => pack.pack === getUserPack(userId));
	return chosen?.pack ?? defaultPack;
}

function commandToFile(command: VGSMatch, pack: string): VGSFile {
	return {
		attachment: `${cdn}/${pack}/${command.file}.ogg`,
		name: `${command.file}.ogg`,
	};
}

client.once(Events.ClientReady, async (readyClient) => {
	try {
		const response = await fetch(config);
		const options = await response.json();
		if (!('V' in options)) throw new Error('Failed to fetch available options.');
		const packsResponse = await fetch(packsConfig);
		const packList = await packsResponse.json();
		if (!Array.isArray(packList) || !packList.length) throw new Error('Failed to fetch available voice packs.');
		vgs = new VGS({ timeout: 0, trigger: ['V', 'A'], options });
		autocompleteLines = buildAutocompleteLines(options);
		packs = packList;
		defaultPack = (packs.find(pack => pack.default) ?? packs[0]).pack;
		await registerCommands(readyClient);
		status.alive = true;
		log(LogLevel.Info, `Ready! Logged in as ${readyClient.user.tag}.`);
	} catch (error) {
		status.alive = false;
		log(LogLevel.Error, error);
	}
});

client.on(Events.MessageCreate, async (message) => {
	if (!status.alive) return;
	if (message.author.bot) return;

	const matches = parseMessage(message.content);
	if (!matches?.length) return;
	log(LogLevel.Info, `Found ${matches.length} commands:`, matches.map(match => match.command));

	try {
		await message.react(emoji);
	} catch (error) {
		log(LogLevel.Error, `Failed to react to message ${message.id}:`, error);
		return;
	}
});

client.on(Events.MessageReactionAdd, async (reaction, user) => {
	if (!status.alive) return;
	if (user.bot) return;
	if (reaction.emoji.id !== emoji) return;

	try {
		if (reaction.partial) await reaction.fetch();
		if (reaction.message.partial) await reaction.message.fetch();
	} catch (error) {
		log(LogLevel.Error, 'Failed to fetch reaction/message:', error);
		return;
	}

	// Skip messages the bot didn't previously add a reaction to.
	if (!reaction.me) return;

	if (!reaction.message.content) return;
	const message = reaction.message as Message<boolean>;
	const matches = parseMessage(message.content);
	if (!matches?.length) return;
	// Play the lines in the voice pack chosen by whoever sent the message.
	const pack = packFor(message.author.id);
	const files = matches.map(match => commandToFile(match, pack)).slice(0, maxAudioClips);
	log(LogLevel.Info, `${user.id} requested (${pack}):`, matches.map(match => match.command));

	try {
		await replyWithVoiceClip(message, files);
	} catch (error) {
		log(LogLevel.Error, 'Voice message failed, falling back to attachment:', error);

		try {
			await replyWithAttachments(message, files);
		} catch (error) {
			log(LogLevel.Error, 'Failed to reply:', error);
			return;
		}
	}
});

client.on(Events.InteractionCreate, async (interaction) => {
	if (interaction.isAutocomplete()) {
		switch (interaction.commandName) {
			case 'vgs':
				await autocompleteVgs(interaction);
				break;
			case 'pack':
				await autocompletePack(interaction);
				break;
		}
		return;
	}

	if (interaction.isChatInputCommand()) {
		try {
			switch (interaction.commandName) {
				case 'status':
					await interaction.reply({
						content: 'Online',
						flags: MessageFlags.Ephemeral,
					});
					break;
				case 'link':
					await interaction.reply({
						content: site,
					});
					break;
				case 'vgs':
					await handleVgs(interaction);
					break;
				case 'pack':
					await handlePack(interaction);
					break;
			}
		} catch (error) {
			log(LogLevel.Error, error);
			const reply = {
				content: 'Something went wrong.',
				flags: MessageFlags.Ephemeral
			} as const;
			if (interaction.deferred || interaction.replied) {
				await interaction.followUp(reply);
			} else {
				await interaction.reply(reply);
			}
		}
		return;
	}
});

async function handleVgs(interaction: ChatInputCommandInteraction): Promise<void> {
	const code = interaction.options.getString('code', true);
	const parsed = vgs?.parse(code);
	if (!parsed) {
		await interaction.reply({ content: `\`${code}\` isn't a VGS command.`, flags: MessageFlags.Ephemeral });
		return;
	}

	await interaction.deferReply(); // Show "Bot is thinking…" to allow more time for processing.
	await interaction.editReply({
		files: [commandToFile(parsed, packFor(interaction.user.id))],
	});
}

async function handlePack(interaction: ChatInputCommandInteraction): Promise<void> {
	const value = interaction.options.getString('pack', true);
	// Accept the pack's folder (picked from autocomplete) or its name (typed out by hand).
	const query = value.trim().toLowerCase();
	const pack = packs.find(pack => pack.pack.toLowerCase() === query || pack.name.toLowerCase() === query);
	if (!pack) {
		await interaction.reply({ content: `\`${value}\` isn't a voice pack.`, flags: MessageFlags.Ephemeral });
		return;
	}

	setUserPack(interaction.user.id, pack.pack);
	await interaction.reply({
		content: `Your VGS lines will now play from the **${pack.name}** voice pack.`,
		flags: MessageFlags.Ephemeral,
	});
}

async function autocompleteVgs(interaction: AutocompleteInteraction) {
	const query = interaction.options.getFocused().trim().toLowerCase();

	let results = autocompleteLines;
	if (query) {
		results = autocompleteLines
			.filter(line => line.search.includes(query))
			// Codes starting with what was typed come first: "vgs" → VGS before VGSA.
			.sort((a, b) => Number(b.code.toLowerCase().startsWith(query)) - Number(a.code.toLowerCase().startsWith(query)) || a.code.length - b.code.length);
	}

	try {
		await interaction.respond(
			results.slice(0, 25).map(line => ({
				name: `${line.code} — ${line.phrase} (${line.category})`.slice(0, 100),
				value: line.code,
			})),
		);
	} catch (error) {
		// Usually means it took longer than 3 seconds, or the user kept typing. Safe to ignore.
		log(LogLevel.Warning, 'Autocomplete response failed:', error);
	}
}

async function autocompletePack(interaction: AutocompleteInteraction) {
	const query = interaction.options.getFocused().trim().toLowerCase();
	const results = packs.filter(pack => pack.name.toLowerCase().includes(query));

	try {
		await interaction.respond(
			results.slice(0, 25).map(pack => ({ name: pack.name, value: pack.pack })),
		);
	} catch (error) {
		log(LogLevel.Warning, 'Autocomplete response failed:', error);
	}
}

createLogFile();
startStatusServer();
client.login(token);
