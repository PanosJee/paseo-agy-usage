# Paseo Antigravity Usage

View Antigravity CLI (`agy`) quota remaining, reset times, and a compact sidebar footer summary in Paseo.

![Antigravity usage card](./assets/marketplace/usage-dark.png)

## How it works

Quota data is fetched exclusively through the official, unmodified CLI command:

```bash
agy -p "/usage" --output-format json
```

- Zero credential/keyring reads and zero direct calls to private `v1internal` endpoints.
- `/usage` returns structured JSON without starting a model turn or consuming model quota.
- Adds both Paseo's native **Usage** source (`Settings → Usage` / `paseo usage ls`) and a compact **sidebar footer row** with an expandable details popover and manual refresh.

## Install

```bash
paseo plugin add git:breathi3552/paseo-agy-usage
```

Requires Paseo >= 0.18.0 and a local `agy` login.

## Development

```bash
npm ci
npm run check
paseo plugin install .
```

## License

[MIT](./LICENSE)
