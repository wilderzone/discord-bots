import { Client, Events, GatewayIntentBits } from 'discord.js';
import { VGS } from '@wilderzone/vgs';

const token = process.env.DISCORD_TOKEN;
const config = 'https://wilderzone.org/vgs/options.json';
const filter = /\b[av][a-z0-9]{1,4}\b/ig;
const client = new Client({
	intents: [
		GatewayIntentBits.Guilds,
		GatewayIntentBits.GuildMessages,
		GatewayIntentBits.MessageContent,
	],
});

let enabled = false;
let vgs: VGS | undefined;

client.once(Events.ClientReady, async (readyClient) => {
	try {
		const response = await fetch(config);
		const options = await response.json();
		if (!('V' in options)) throw new Error('Failed to fetch available options.');
		vgs = new VGS({ timeout: 0, trigger: ['V', 'A'], options });
		enabled = true;
		console.log(`Ready! Logged in as ${readyClient.user.tag}.`);
	} catch (error) {
		enabled = false;
		console.error(error);
	}
});

client.on(Events.MessageCreate, async (message) => {
	if (!enabled) return;
	if (message.author.bot) return;

	const matches = message.content.match(filter);
	const parsed = matches?.map(match => vgs?.parse(match)).filter(match => !!match);
	if (!parsed?.length) return;
	console.log(`Found ${parsed.length} commands:`, parsed.map(command => command.command));
});

client.login(token);
