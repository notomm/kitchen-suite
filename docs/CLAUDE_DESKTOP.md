# The Kitchen Suite in a chat with Claude

Two ways to let Claude work in the programs. Both are optional and off until you switch them on, and both stay on your computer.

| | Claude Desktop (chat) | Claude Code (terminal) |
| :-- | :-- | :-- |
| Set up | once for the whole suite, one click | one command per program |
| Programs | Whisk, Pan, Spatula, Diffuser, Ladle, Colander | the same |

## Claude Desktop

You need the [Claude app](https://claude.com/download) for Windows or Mac.

1. In any program press the robot button (top right) and switch the connection on.
2. In the same window press **Add to Claude Desktop…**, then **Install** in Claude Desktop. Once is enough for every program.
3. In a new chat, ask something like *“Which Kitchen programs are open?”* or *“In Pan, make a kit with four frog sounds.”*

Claude sees a program's tools while that program is open and its connection is on. It can also open a program for you.
What it changes appears live and can be undone in the program.

If the button cannot find Claude Desktop, it shows you the file `Kitchen-Suite.mcpb`: install it from Claude Desktop's
settings, under **Extensions**.

## Can I use it on claude.ai or on the phone?

No. There, connectors are contacted by Anthropic's servers over the internet, and the programs only answer on your own
computer. Opening them to the internet would let anyone who finds the address try to control them, so the suite doesn't do it.

## How it works

`packages/suite-core/claude-desktop` is a small MCP server without dependencies, in one file. It reads which programs
exist from the `Kitchen` folder in your application data, asks the open ones at `127.0.0.1` with their own secret key,
and passes the tool calls on. It connects to nothing else.
