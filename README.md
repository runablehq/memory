# mem

Agent memory store. Three operators, one tool.

```
mem [query]                     recall (search, list, or get by ID)
mem + "content" [--tag a,b]     remember
mem - <id>                      forget
```

## Install

```bash
bun run install:all
```

## Usage

```bash
mem                             # list recent
mem "deploy"                    # search
mem 7sjtNVyZrNIa                # get by ID
mem + "chose Bun" --tag deploy  # remember
mem - 7sjtNVyZrNIa              # forget
echo "long" | mem + --tag notes # stdin
mem "old" --json | jq .         # pipe
```

## Flags

```
--tag a,b     filter (read) or apply (write)
--json        structured output
--full        full content inline
--limit n     max results (default 20)
--image path  attach image
--title text  set title
--export dir  export image
```

## Storage

`~/.mem/mem.db` — SQLite with FTS5 full-text search.
