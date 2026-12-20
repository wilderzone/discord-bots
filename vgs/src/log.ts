import { appendFileSync, mkdirSync, writeFileSync } from 'node:fs';

/*
 * Logs to a text file on disk.
 */

const directory = new URL('../', import.meta.url);
const file = new URL('log.txt', directory);

export const LogLevel = {
	Info: 0,
	Warning: 1,
	Error: 2,
} as const;

const header = {
	[LogLevel.Info]:    '[INFO]   ',
	[LogLevel.Warning]: '[WARNING]',
	[LogLevel.Error]:   '[ERROR]  ',
} as const;

const method = {
	[LogLevel.Info]:    console.info,
	[LogLevel.Warning]: console.warn,
	[LogLevel.Error]:   console.error,
} as const;

export function createLogFile(): void {
	mkdirSync(directory, { recursive: true });
	writeFileSync(file, '');
}

/**
 * Log a message to the console and to disk.
 * 
 * @param level The severity of the log message.
 * @param content The message content.
 */
export function log(level: typeof LogLevel.Info | typeof LogLevel.Warning | typeof LogLevel.Error, ...content: any[]): void {
	const timestamp = new Date().toISOString();
	method[level](timestamp, header[level], ...content);
	const line = `${timestamp} ${header[level]} ${content.join(' ')}\n`;
	appendFileSync(file, line);
}
