# Amazon MCP Server

This server allows you to interact with Amazon's services using the MCP (Model Context Protocol) framework. This lets you use your Amazon account through ChatGPT or Claude AI interfaces.

## Features

- **Product search**: Search for products on Amazon
- **Product details**: Retrieve detailed information about a specific product on Amazon
- **Cart management**: Add items or clear your Amazon cart
- **Ordering**: Place orders (fake for demonstration purposes)
- **Orders history**: Retrieve your recent Amazon orders details

## Demo

Simple demo, showcasing a quick product search and purchase.

![Demo GIF video](./demo.gif)

## Full Demo

Another more complex demo with products search, leveraging Claude AI recommendations to compare and make a decision, then purchase.

It showcases how natural and powerful the Amazon MCP integration could be inside a conversation

Video: https://www.youtube.com/watch?v=xas2CLkJDYg

## Install

Install dependencies

```sh
npm install -D
```

Build the project

```sh
npm run build
```

## Claude Desktop Integration

Create or update `~/Library/Application Support/Claude/claude_desktop_config.json` with the path to the MCP server.

```json
{
  "mcpServers": {
    "amazon": {
      "command": "node",
      "args": ["/Users/admin/dev/mcp-server-amazon/build/index.js"]
    }
  }
}
```

Restart the Claude Desktop app to apply the changes. You should now see the Amazon MCP server listed in the Claude Desktop app.

|                                  |                                    |
| :------------------------------: | :--------------------------------: |
| ![screenshot](./screenshot.webp) | ![screenshot2](./screenshot2.webp) |

## Persistent browser profile (optional)

By default every tool call starts a fresh browser and loads `amazonCookies.json`. Amazon rotates some cookies on
every visit, and a new browser each time looks like a new device, so sessions can expire quickly (in particular the
extra sign-in Amazon asks for before showing order history).

Set `AMAZON_PROFILE_DIR` to keep one Chrome running on a persistent profile instead:

| Variable | Purpose |
|---|---|
| `AMAZON_PROFILE_DIR` | Profile directory. One long-lived browser uses it; rotated cookies stay in it. |
| `CHROME_PATH` | Chrome binary. Pin one build and use it everywhere the profile is opened. |
| `IS_BROWSER_VISIBLE=true` | Run Chrome headed (e.g. on a virtual display) so it is not reported as headless. |
| `BROWSER_IDLE_CLOSE_MS` | Close Chrome after this long without tool calls (default 600000 = 10 min; `0` = never). It relaunches on the next call with the same profile, so only that call is a few seconds slower. |
| `AMAZON_USER_AGENT` | Optional override. Unset (the default with a profile) means the real browser's user agent, which keeps the user agent, client hints and platform consistent. |

`amazonCookies.json` is then only used to seed an empty profile. Sign in once with `node build/login.js` on a
display (it ticks "Keep me signed in" and exits when the orders page loads; set `COOKIES_OUT` to also save a cookie
backup). Stop the server while signing in: Chrome locks the profile.

## Troubleshooting

The MCP server logs its output to a file. If you encounter any issues, you can check the log file for more information.

See `~/Library/Logs/Claude/mcp-server-amazon.log`

## License

[The MIT license](./LICENSE)
