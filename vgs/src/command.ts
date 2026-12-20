import { Client, SlashCommandBuilder } from 'discord.js';

const DEV = process.env.DEV;

const commands = [
	new SlashCommandBuilder()
		.setName('status')
		.setDescription('Check if the VGS-o-matic bot is online'),
	new SlashCommandBuilder()
		.setName('link')
		.setDescription('Get a link to the online VGS player'),
	new SlashCommandBuilder()
		.setName('vgs')
		.setDescription('Play a VGS line')
		.addStringOption(option => option
			.setName('code')
			.setDescription('The VGS command')
			.setRequired(true)
			.setAutocomplete(true)
		),
	new SlashCommandBuilder()
		.setName('pack')
		.setDescription('Choose your voice pack')
		.addStringOption(option => option
			.setName('pack')
			.setDescription('The voice pack')
			.setRequired(true)
			.setAutocomplete(true)
		),
];

export async function registerCommands(readyClient: Client<true>): Promise<void> {
	if (DEV) {
		const guild = await readyClient.guilds.fetch('1520917653793935503');
		await guild.commands.set(commands);
	} else {
		await readyClient.application.commands.set(commands);
	}
}
