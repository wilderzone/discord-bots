import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { log, LogLevel } from './log.ts';

/*
 * Remembers which voice pack each user has chosen.
 *
 * Choices are kept in a JSON file on disk.
 */

const directory = new URL('../data/', import.meta.url);
const file = new URL('user-packs.json', directory);

/** User ID → the voice pack they chose, e.g. `"SoldierMale01"`. */
const userPacks: Record<string, string> = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {};

/** The voice pack a user has chosen, or `undefined` if they haven't chosen one. */
export function getUserPack(userId: string): string | undefined {
	return userPacks[userId];
}

/** Save a user's chosen voice pack. */
export function setUserPack(userId: string, pack: string): void {
	userPacks[userId] = pack;
	mkdirSync(directory, { recursive: true });
	writeFileSync(file, JSON.stringify(userPacks, null, '\t'));
	log(LogLevel.Info, `Set pack preference for ${userId} to: ${pack}`);
}
