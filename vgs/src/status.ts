import http from 'node:http';
import { log, LogLevel } from './log.ts';

const hostname = 'localhost';
const port = 3000;

export const status = {
	alive: false,
};

const server = http.createServer((request, response) => {
	const url = new URL(`http://${hostname}${request.url}`);
	const path = url.pathname;

	if (path === '/status') {
		response.statusCode = status.alive ? 200 : 500;
		response.setHeader('Content-Type', 'text/plain');
		response.end(status.alive ? 'Alive' : 'Offline');
		return;
	}

	response.statusCode = 404;
	response.end();
});

export function startStatusServer(): void {
	server.listen(port, hostname, () => {
		log(LogLevel.Info, `Status server running: http://${hostname}:${port}/status`);
	});
}
