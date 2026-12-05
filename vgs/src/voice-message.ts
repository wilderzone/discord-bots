import { spawn } from 'node:child_process';
import { AttachmentBuilder, MessageFlags, type Message } from 'discord.js';
import { type VGSFile } from './attachment.ts';

/*
 * Send VGS clips as Discord voice messages.
 *
 * Discord's requirements for a voice message:
 *  - Exactly one attachment, Ogg container with Opus audio
 *  - Attachment duration (seconds) and waveform (base64, up to 256 bytes of 0–255)
 *  - The IS_VOICE_MESSAGE flag
 *  - No text content, embeds, or components in the same message
 *
 * Several clips can be joined into one voice message, with a short gap between them.
 *
 * Needs ffmpeg on the PATH (or FFMPEG_PATH set, e.g. from the `ffmpeg-static` package).
 */

const FFMPEG = process.env.FFMPEG_PATH ?? 'ffmpeg';
/** The number of samples used to produce the waveform. `256` is Discord's maximum. */
const WAVEFORM_SAMPLES = 256;
/** Opus's native rate; all clips are decoded to this. */
const SAMPLE_RATE = 48000;
/** 16-bit mono PCM. */
const BYTES_PER_SAMPLE = 2;
/** The file name to use when a voice message contains multiple clips. */
const DEFAULT_FILE_NAME = 'voice-message.ogg';
/** The duration of silence between clips, in seconds. */
const AUDIO_CLIP_GAP = 0.15;

/** Decoded audio per URL, so each clip is downloaded and decoded only once. */
const pcmCache = new Map<string, Promise<Buffer>>();
/** Finished voice clips per combination of URLs. */
const clipCache = new Map<string, Promise<VoiceClip>>();

export interface VoiceClip {
	/** Ogg/Opus audio, ready to upload. */
	opus: Buffer;
	/** The duration of the audio clip, in seconds. */
	duration: number;
	/** The base64-encoded waveform bytes. */
	waveform: string;
}

/** Join one or more source clips (any format ffmpeg reads) into a voice-message-ready clip. */
export async function toVoiceClip(sources: Buffer[]): Promise<VoiceClip> {
	const pcmParts = await Promise.all(sources.map(decodeToPcm));
	return encodeVoiceClip(pcmParts);
}

/** Fetch clips by URL and join them into one voice clip, caching the results. */
export function getVoiceClip(urls: string | string[]): Promise<VoiceClip> {
	const list = Array.isArray(urls) ? urls : [urls];
	if (list.length === 0) return Promise.reject(new Error('No clip URLs given.'));

	const key = list.join('|');
	return cached(clipCache, key, async () => {
		const pcmParts = await Promise.all(list.map(url => cached(pcmCache, url, () => fetchAndDecode(url))));
		return encodeVoiceClip(pcmParts);
	});
}

/** Reply to a message with one or more clips joined into a single voice message. */
export async function replyWithVoiceClip(
	message: Message,
	files: VGSFile[],
) {
	const name = files.length === 1 ? files[0].name : DEFAULT_FILE_NAME;
	const urls = files.map(file => file.attachment);
	const clip = await getVoiceClip(urls);
	const file = new AttachmentBuilder(clip.opus, { name })
		.setDuration(clip.duration)
		.setWaveform(clip.waveform);

	return message.reply({
		files: [file],
		flags: MessageFlags.IsVoiceMessage,
		allowedMentions: { repliedUser: false },
	});
}

async function fetchAndDecode(url: string): Promise<Buffer> {
	const response = await fetch(url);
	if (!response.ok) throw new Error(`Failed to fetch ${url}: HTTP ${response.status}`);
	return decodeToPcm(Buffer.from(await response.arrayBuffer()));
}

/** Decode any audio to raw 48 kHz mono 16-bit PCM, so clips of different formats can be joined. */
function decodeToPcm(source: Buffer): Promise<Buffer> {
	return ffmpeg(source, ['-i', 'pipe:0', '-ac', '1', '-ar', String(SAMPLE_RATE), '-f', 's16le', 'pipe:1']);
}

async function encodeVoiceClip(pcmParts: Buffer[]): Promise<VoiceClip> {
	const silence = Buffer.alloc(Math.round(AUDIO_CLIP_GAP * SAMPLE_RATE) * BYTES_PER_SAMPLE);
	const joined: Buffer[] = [];
	pcmParts.forEach((part, i) => {
		if (i > 0 && silence.length) joined.push(silence);
		joined.push(part);
	});
	const pcm = Buffer.concat(joined);

	const sampleCount = Math.floor(pcm.length / BYTES_PER_SAMPLE);
	if (sampleCount === 0) throw new Error('Clips decoded to zero samples.');

	const opus = await ffmpeg(pcm, [
		'-f', 's16le', '-ar', String(SAMPLE_RATE), '-ac', '1', '-i', 'pipe:0',
		'-c:a', 'libopus', '-b:a', '64k', '-f', 'ogg', 'pipe:1',
	]);

	return {
		opus,
		duration: sampleCount / SAMPLE_RATE,
		waveform: makeWaveform(pcm, sampleCount),
	};
}

/** Peak amplitude per bucket, normalised so the loudest bucket is 255. */
function makeWaveform(pcm: Buffer, sampleCount: number): string {
	const buckets = Math.min(WAVEFORM_SAMPLES, sampleCount);
	const size = sampleCount / buckets;
	const peaks: number[] = [];

	for (let i = 0; i < buckets; i++) {
		const start = Math.floor(i * size);
		const end = Math.max(start + 1, Math.floor((i + 1) * size));
		let peak = 0;
		for (let s = start; s < end; s++) {
			peak = Math.max(peak, Math.abs(pcm.readInt16LE(s * BYTES_PER_SAMPLE)));
		}
		peaks.push(peak);
	}

	const loudest = Math.max(...peaks, 1);
	return Buffer.from(peaks.map(p => Math.round((p / loudest) * 255))).toString('base64');
}

/** Memoise a promise by key; failures are dropped so they can be retried. */
function cached<T>(cache: Map<string, Promise<T>>, key: string, create: () => Promise<T>): Promise<T> {
	let value = cache.get(key);
	if (!value) {
		value = create();
		cache.set(key, value);
		value.catch(() => cache.delete(key));
	}
	return value;
}

/** Pipe a buffer through ffmpeg and collect the output. `args` must include input and output. */
function ffmpeg(input: Buffer, args: string[]): Promise<Buffer> {
	return new Promise((resolve, reject) => {
		const proc = spawn(FFMPEG, ['-hide_banner', '-loglevel', 'error', ...args]);
		const out: Buffer[] = [];
		const err: Buffer[] = [];
		proc.stdout.on('data', chunk => out.push(chunk));
		proc.stderr.on('data', chunk => err.push(chunk));
		proc.on('error', reject); // e.g. ffmpeg is not installed
		proc.on('close', code => {
			if (code === 0) resolve(Buffer.concat(out));
			else reject(new Error(`ffmpeg exited with ${code}: ${Buffer.concat(err).toString().trim()}`));
		});
		proc.stdin.on('error', () => {}); // ffmpeg may close stdin early; the exit code reports real failures.
		proc.stdin.end(input);
	});
}
