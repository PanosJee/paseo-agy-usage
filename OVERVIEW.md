# Antigravity Usage

View Antigravity CLI (`agy`) quota remaining, reset times, and a compact sidebar footer summary in Paseo.

## How it works

The plugin invokes the official, unmodified `agy -p "/usage" --output-format json` command using your existing local `agy` sign-in. It never reads OS keyrings, extracts OAuth tokens, or calls private backend endpoints directly, and `/usage` does not start a model turn or consume model quota.

## Setup

Requires Paseo >= 0.18.0 and a signed-in local `agy` CLI installation on the daemon host (macOS, Linux, or Windows).

## Capabilities

- Registers an Antigravity usage source in Paseo's native Usage settings and CLI (`paseo usage ls`), associated with `better-paseo-antigravity` and `antigravity`.
- Adds a compact Antigravity sidebar footer row showing Gemini 5-hour and weekly usage percentages, with a popover displaying all reported quota pools, reset times, and a manual Refresh action.
- Caches sidebar quota lookups for 5 minutes on the daemon to avoid unnecessary CLI calls.
