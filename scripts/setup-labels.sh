#!/bin/sh
# Creates (or updates) the issue labels the forms in .github/ISSUE_TEMPLATE use. Needs the GitHub CLI, signed in.
# Run once: sh scripts/setup-labels.sh
R=7bajwa/Canopy
gh label create "bug"             -R $R -f -c d73a4a -d "Something is broken"
gh label create "feature request" -R $R -f -c a2eeef -d "A new feature or a change"
gh label create "plant request"   -R $R -f -c 3fa34d -d "A plant for the library"
gh label create "question"        -R $R -f -c d876e3 -d "How do I...? / help"
gh label create "engine"          -R $R -f -c 5319e7 -d "Core engine: changes can affect saved plants"
gh label create "android"         -R $R -f -c c5def5 -d "Only on Android"
gh label create "windows"         -R $R -f -c c5def5 -d "Only on Windows"
gh label create "confirmed"       -R $R -f -c fbca04 -d "Reproduced"
gh label create "duplicate"       -R $R -f -c cfd3d7 -d "Already reported"
gh label create "wontfix"         -R $R -f -c ffffff -d "Will not be changed"
