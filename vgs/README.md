# VGS-o-matic
Detects VGS commands in Discord messages and plays the associated voice line.


## Commands

### Ping
Simply checks if the bot is running. If so, it will reply with "Pong".


### Link
Returns a link to the online VGS player (https://wilderzone.org/vgs).


### VGS
Directly invoke a voice line.


## Status
You can check the status of the bot over HTTP by visiting `http://localhost:3000/status`. This will return `200` if the bot is up and running, or `500` if the bot is down.
