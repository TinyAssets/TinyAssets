# TinyAssets

An agent of your own in the chat bubble: connect any model source, then build what you need from there.

## Try it

The hosted app is the supported way in. Android is in a closed Google Play test, not a public store listing. The steps, what to expect, and how to report a bug are in [docs/getting-started/testers.md](docs/getting-started/testers.md).

- Web app: <https://tinyassets.io/app>
- Start page (web, Claude or ChatGPT connector, Android, desktop): <https://tinyassets.io/start/>
- Android closed test: <https://play.google.com/apps/testing/io.tinyassets.app>

You connect your own model subscription. This project does not supply a model. What is free, and what is not built yet, is on <https://tinyassets.io/fine-print/>.

Running the production server on your own machine is not a supported install. Status: [docs/getting-started/self-hosting.md](docs/getting-started/self-hosting.md).

<!-- direction:start -->
## Direction

The founder owns this section. To re-steer, replace a line; never add one beside it.
`python scripts/sync_direction.py` copies it verbatim into `AGENTS.md`.

1. Give people their own AI agent, as good as or better than the leading ones.
2. It runs on whatever AI they connect, using their strongest by default.
3. People shape their agent by editing its files. We don't build feature editors.
4. Ship the new platform first, then improve it live in small steps. Improvements never hold a launch.
5. Get into the app stores and AI connector directories, and stay up 24/7 without anyone's computer on.

Where any older doc disagrees with this section, this section wins.
<!-- direction:end -->

## Links

- App: <https://tinyassets.io/app>
- MCP connector (add it as a custom connector in Claude or ChatGPT): <https://tinyassets.io/mcp>
- Testers: [docs/getting-started/testers.md](docs/getting-started/testers.md)
- Live status (deployed sha, canary, providers): <https://tinyassets.io/fine-print>

## Contributing

How to contribute, and what this repo does not promise, is [CONTRIBUTING.md](CONTRIBUTING.md). How work is done here: [AGENTS.md](AGENTS.md).

## License

MIT — see [LICENSE](LICENSE). Built by Jonathan Farnsworth (jonathan.m.farnsworth@gmail.com, [@Jonnyton](https://github.com/Jonnyton)); the only co-authors are the project's own AI agents.
