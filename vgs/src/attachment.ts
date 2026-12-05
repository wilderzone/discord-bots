import { Message } from 'discord.js';

export interface VGSFile {
	attachment: string;
	name: string;
}

/** Reply to a message with one or more file attachments. */
export async function replyWithAttachments(message: Message<boolean>, files: VGSFile[]) {
	return await message.reply({
		files: files.slice(0, 10),               // Discord's per-message attachment limit.
		allowedMentions: { repliedUser: false }, // Don't ping the original poster.
	});
}
