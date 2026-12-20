# VGS-o-matic
Detects VGS commands in Discord messages and plays the associated voice line.

[Try it out](https://discord.gg/dd8JgzJ) • [Add it to your server](https://discord.com/oauth2/authorize?client_id=1578694758837133394) • [Learn more](https://wilderzone.org/docs/vgs-o-matic)

![An example of a VGS command being detected in a chat message](./docs/assets/reaction-example.png)


## Commands

### Status
Simply checks if the bot is running. If so, it will reply with "Online".


### Link
Returns a link to the online VGS player (https://wilderzone.org/vgs).


### VGS
Directly invoke a voice line.


### Voice packs
You can choose the voice pack that your VGS lines play in with `/pack`. Each choice is saved to `data/user-packs.json`, so it survives a restart of the bot. Retain this file when redeploying.


### Help
Returns a link to the VGS-o-matic documentation (https://wilderzone.org/docs/vgs-o-matic).


## Status
You can check the status of the bot over HTTP by visiting `http://localhost:3000/status`. This will return `200` if the bot is up and running, or `500` if the bot is down.
