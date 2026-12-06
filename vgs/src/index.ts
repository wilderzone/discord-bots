import { AutocompleteInteraction, ChatInputCommandInteraction, Client, Events, GatewayIntentBits, Message, MessageFlags, Partials } from 'discord.js';
import { VGS, type VGSMatch, type VGSOption } from '@wilderzone/vgs';
import { replyWithAttachments, type VGSFile } from './attachment.ts';
import { registerCommands } from './command.ts';
import { startStatusServer, status } from './status.ts';
import { replyWithVoiceClip } from './voice-message.ts';

const token = process.env.DISCORD_TOKEN;
if (!token) throw new Error('Discord token not found.');

const cdn = 'https://cdn.wilderzone.org/ta/voicepacks/SoldierMale02';
const config = 'https://wilderzone.org/vgs/options.json';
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
let vgs: VGS | undefined;

interface VGSAutocompleteLine {
	code: string;     // "VGS"
	phrase?: string;  // "Shazbot!"
	category: string; // "Global"
	search: string;   // Lowercase text to match against.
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

function commandToFile(command: VGSMatch): VGSFile {
	return {
		attachment: `${cdn}/${command.file}.ogg`,
		name: `${command.file}.ogg`,
	};
}

client.once(Events.ClientReady, async (readyClient) => {
	try {
		const response = await fetch(config);
		const options = await response.json();
		if (!('V' in options)) throw new Error('Failed to fetch available options.');
		vgs = new VGS({ timeout: 0, trigger: ['V', 'A'], options });
		autocompleteLines = buildAutocompleteLines(options);
		await registerCommands(readyClient);
		status.alive = true;
		console.info(`Ready! Logged in as ${readyClient.user.tag}.`);
	} catch (error) {
		status.alive = false;
		console.error(error);
	}
});

client.on(Events.MessageCreate, async (message) => {
	if (!status.alive) return;
	if (message.author.bot) return;

	const matches = parseMessage(message.content);
	if (!matches?.length) return;
	console.info(`Found ${matches.length} commands:`, matches.map(match => match.command));

	try {
		await message.react(emoji);
	} catch (error) {
		console.error(`Failed to react to message ${message.id}:`, error);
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
		console.error('Failed to fetch reaction/message:', error);
		return;
	}

	// Skip messages the bot didn't previously add a reaction to.
	if (!reaction.me) return;

	if (!reaction.message.content) return;
	const message = reaction.message as Message<boolean>;
	const matches = parseMessage(message.content);
	if (!matches?.length) return;
	const files = matches.map(commandToFile).slice(0, maxAudioClips);
	console.info(`${user.id} requested:`, matches.map(match => match.command));

	try {
		await replyWithVoiceClip(message, files);
	} catch (error) {
		console.error('Voice message failed, falling back to attachment:', error);

		try {
			await replyWithAttachments(message, files);
		} catch (error) {
			console.error('Failed to reply:', error);
			return;
		}
	}
});

client.on(Events.InteractionCreate, async (interaction) => {
	if (interaction.isAutocomplete()) {
		if (interaction.commandName === 'vgs') {
			await autocompleteVgs(interaction);
		}
		return;
	}

	if (interaction.isChatInputCommand()) {
		try {
			switch (interaction.commandName) {
				case 'ping':
					await interaction.reply({
						content: 'Pong',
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
			}
		} catch (error) {
			console.error(error);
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
		files: [commandToFile(parsed)],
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
		console.warn('Autocomplete response failed:', error);
	}
}

startStatusServer();
client.login(token);
