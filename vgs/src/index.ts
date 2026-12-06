import { Client, Events, GatewayIntentBits, Message, Partials } from 'discord.js';
import { VGS, type VGSMatch } from '@wilderzone/vgs';
import { replyWithAttachments, type VGSFile } from './attachment.ts';
import { startStatusServer, status } from './status.ts';
import { replyWithVoiceClip } from './voice-message.ts';

const token = process.env.DISCORD_TOKEN;
if (!token) throw new Error('Discord token not found.');

const cdn = 'https://cdn.wilderzone.org/ta/voicepacks/SoldierMale02';
const config = 'https://wilderzone.org/vgs/options.json';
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

let vgs: VGS | undefined;

function parseMessage(message: string): VGSMatch[] {
	const filtered = message.match(filter) ?? [];
	const matched = filtered.map(match => vgs?.parse(match)).filter(match => !!match);
	return matched;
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

startStatusServer();
client.login(token);
