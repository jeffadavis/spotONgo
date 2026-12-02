#!/bin/bash
# Double-click to start the spotONgo Eos helper and open the app.
# Leave the Terminal window open while you work. Close it to stop the helper.
cd "$(dirname "$0")"
export PATH="/usr/local/bin:/opt/homebrew/bin:$PATH"
if ! command -v node >/dev/null 2>&1; then
  osascript -e 'display dialog "spotONgo needs Node.js (free) to talk to Eos.\n\nInstall the LTS version from nodejs.org, then double-click Start spotONgo again." buttons {"Open nodejs.org"} default button 1 with title "spotONgo"' >/dev/null 2>&1
  open "https://nodejs.org/"
  exit 1
fi
clear
echo "spotONgo helper"
echo "Leave this window open while you work. Close it to stop."
echo
exec node eos-bridge.js --open
