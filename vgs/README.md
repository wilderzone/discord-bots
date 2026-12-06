# VGS-o-matic
Detects VGS commands in Discord messages and plays the associated voice line.

![An example of a VGS command being detected in a chat message](./assets/reaction-example.png)


## Commands

### Ping
Simply checks if the bot is running. If so, it will reply with "Pong".


### Link
Returns a link to the online VGS player (https://wilderzone.org/vgs).


### VGS
Directly invoke a voice line.


### Voice packs
You can choose the voice pack that your VGS lines play in with `/pack`. Each choice is saved to `data/user-packs.json`, so it survives a restart of the bot. Retain this file when redeploying.


## Status
You can check the status of the bot over HTTP by visiting `http://localhost:3000/status`. This will return `200` if the bot is up and running, or `500` if the bot is down.
