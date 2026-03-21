# VHS tape for mem demo
# https://github.com/charmbracelet/vhs

Output assets/demo.gif

Set Shell "bash"
Set FontSize 14
Set Width 860
Set Height 460
Set Padding 16
Set Theme "GitHub Dark"
Set TypingSpeed 30ms
Set CursorBlink false

Sleep 500ms

# Install the skill
Type "npx skills add runablehq/memory --all --global"
Enter
Sleep 5s

# Remember something
Type `mem + "chose SQLite for simplicity" --tag architecture`
Enter
Sleep 2s

# Remember more
Type `mem + "user prefers dark mode" --tag prefs`
Enter
Sleep 2s

# List recent memories
Type "mem"
Enter
Sleep 2s

# Search
Type `mem "SQLite"`
Enter
Sleep 2s

# Search with JSON
Type `mem "dark" --json`
Enter
Sleep 2s

# List installed skills
Type "npx skills ls"
Enter
Sleep 3s

Sleep 1s
