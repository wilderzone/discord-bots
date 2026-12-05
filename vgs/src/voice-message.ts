import { spawn } from 'node:child_process';
import { AttachmentBuilder, MessageFlags, type Message } from 'discord.js';

/*
 * Send VGS clips as Discord voice messages.
 *
 * Discord's requirements for a voice message:
 *  - Exactly one attachment, Ogg container with Opus audio
 *  - Attachment duration (seconds) and waveform (base64, up to 256 bytes of 0–255)
 *  - The IS_VOICE_MESSAGE flag
 *  - No text content, embeds, or components in the same message
 *
 * Needs ffmpeg on the PATH (or FFMPEG_PATH set, e.g. from the `ffmpeg-static` package).
 */

const FFMPEG = process.env.FFMPEG_PATH ?? 'ffmpeg';
/** The number of samples used to produce the waveform. `256` is Discord's maximum. */
const WAVEFORM_SAMPLES = 256;
/** The sample rate used to measure the audio clip's duration & waveform. */
const ANALYSIS_RATE = 8000;

// Clips never change, so convert each one once and reuse it.
const cache = new Map<string, Promise<VoiceClip>>();

export interface VoiceClip {
	/** Ogg/Opus audio, ready to upload. */
	opus: Buffer;
	/** The duration of the audio clip, in seconds. */
	duration: number;
	/** The base64-encoded waveform bytes. */
	waveform: string;
}

/** Convert an audio clip (e.g. Ogg/Vorbis) into a voice-message-ready clip, using ffmpeg. */
export async function toVoiceClip(source: Buffer): Promise<VoiceClip> {
	const [opus, pcm] = await Promise.all([
		ffmpeg(source, ['-c:a', 'libopus', '-b:a', '64k', '-ar', '48000', '-ac', '1', '-f', 'ogg']),
		ffmpeg(source, ['-ac', '1', '-ar', String(ANALYSIS_RATE), '-f', 's16le']),
	]);

	const sampleCount = Math.floor(pcm.length / 2);
	if (sampleCount === 0) throw new Error('Clip decoded to zero samples.');

	return {
		opus,
		duration: sampleCount / ANALYSIS_RATE,
		waveform: makeWaveform(pcm, sampleCount),
	};
}

/** Fetch a clip by URL and convert it, caching the result. */
export function getVoiceClip(url: string): Promise<VoiceClip> {
	let clip = cache.get(url);
	if (!clip) {
		clip = (async () => {
			const response = await fetch(url);
			if (!response.ok) throw new Error(`Failed to fetch ${url}: HTTP ${response.status}`);
			const bytes = await response.arrayBuffer();
			return toVoiceClip(Buffer.from(bytes));
		})();
		cache.set(url, clip);
		clip.catch(() => cache.delete(url)); // Let a failed clip be retried later.
	}
	return clip;
}

/** Reply to a message with a clip as a voice message. */
export async function replyWithVoiceClip(message: Message, url: string, name = 'voice-message.ogg') {
	const clip = await getVoiceClip(url);
	const file = new AttachmentBuilder(clip.opus, { name })
		.setDuration(clip.duration)
		.setWaveform(clip.waveform);

	return message.reply({
		files: [file],
		flags: MessageFlags.IsVoiceMessage,
		allowedMentions: { repliedUser: false },
	});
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
			peak = Math.max(peak, Math.abs(pcm.readInt16LE(s * 2)));
		}
		peaks.push(peak);
	}

	const loudest = Math.max(...peaks, 1);
	return Buffer.from(peaks.map(p => Math.round((p / loudest) * 255))).toString('base64');
}

/** Pipe a buffer through ffmpeg and collect the output. */
function ffmpeg(input: Buffer, outputArgs: string[]): Promise<Buffer> {
	return new Promise((resolve, reject) => {
		const proc = spawn(FFMPEG, ['-hide_banner', '-loglevel', 'error', '-i', 'pipe:0', ...outputArgs, 'pipe:1']);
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
