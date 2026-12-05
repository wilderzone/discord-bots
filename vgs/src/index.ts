import { Client, Events, GatewayIntentBits, Message, Partials } from 'discord.js';
import { VGS, type VGSMatch } from '@wilderzone/vgs';
import { replyWithVoiceClip } from './voice-message.ts';

const token = process.env.DISCORD_TOKEN;
if (!token) throw new Error('Discord token not found.');

const cdn = 'https://cdn.wilderzone.org/ta/voicepacks/SoldierMale02';
const config = 'https://wilderzone.org/vgs/options.json';
const emoji = '1578909285851594803';
const filter = /\b[av][a-z0-9]{1,4}\b/ig;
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

let enabled = false;
let vgs: VGS | undefined;

function parseMessage(message: string): VGSMatch[] {
	const filtered = message.match(filter) ?? [];
	const matched = filtered.map(match => vgs?.parse(match)).filter(match => !!match);
	return matched;
}

function commandToFile(command: VGSMatch): { attachment: string, name: string } {
	return {
		attachment: `${cdn}/${command.file}.ogg`,
		name: `${command.file}.ogg`,
	};
}

async function replyWithAttachment(message: Message<boolean>, matches: VGSMatch[]): Promise<void> {
	const files = matches.map(commandToFile);
	await message.reply({
		files: files.slice(0, 10),               // Discord's per-message attachment limit.
		allowedMentions: { repliedUser: false }, // Don't ping the original poster.
	});
}

client.once(Events.ClientReady, async (readyClient) => {
	try {
		const response = await fetch(config);
		const options = await response.json();
		if (!('V' in options)) throw new Error('Failed to fetch available options.');
		vgs = new VGS({ timeout: 0, trigger: ['V', 'A'], options });
		enabled = true;
		console.info(`Ready! Logged in as ${readyClient.user.tag}.`);
	} catch (error) {
		enabled = false;
		console.error(error);
	}
});

client.on(Events.MessageCreate, async (message) => {
	if (!enabled) return;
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
	if (!enabled) return;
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
	console.info(`${user.id} requested:`, matches.map(match => match.command));

	try {
		const file = commandToFile(matches[0]);
		await replyWithVoiceClip(message, file.attachment, file.name);
	} catch (error) {
		console.error('Voice message failed, falling back to attachment:', error);

		try {
			await replyWithAttachment(message, matches);
		} catch (error) {
			console.error('Failed to reply:', error);
			return;
		}
	}
});

client.login(token);
