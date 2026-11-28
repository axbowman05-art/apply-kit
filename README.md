# Apply Kit

Apply Kit finds open internships and entry-level jobs for your major and fills in the applications for you, up to the Submit button. **You press Submit yourself.** The one exception is Handshake quick apply, which sends only the jobs you check and confirm.

- **Runs on your own computer.** Your profile, resume and saved answers are stored only on your machine. There's no Apply Kit account, server or cloud. They go to an employer only when Apply Kit fills that employer's application.
- **No AI.** It fills from what you told it in Setup and what's on your resume. A required question it can't answer becomes a "Needs you" item instead of a guess. Answer it once, and the same question is filled automatically on later applications. The one judgment call: if you leave "How did you hear about us?" blank in Setup, it picks Handshake, then a job board, then an online source, and never a campus or career-fair option.
- **Free.**

## Download

Get the latest installer from [Releases](../../releases/latest):

- **Windows:** `Apply-Kit-Setup-x.y.z.exe`
- **Mac:** `Apply-Kit-x.y.z-mac.dmg`

The app isn't code-signed yet, so Windows and macOS will warn you the first time you open it. [docs/install-guide.md](docs/install-guide.md) walks you through the warning and the first 10 minutes of setup.

You need **Microsoft Edge or Google Chrome** installed. Apply Kit fills applications in a browser window you can watch.

## What it works with

| Site | What Apply Kit does |
|---|---|
| Greenhouse | Fills the application |
| Lever | Fills the application (you solve any "I'm not a robot" check) |
| Workday | Signs in or creates the company account, then fills each page up to Review. Some sites need you to sign in, enter an email code or finish a field yourself |
| Handshake | Finds jobs. For quick-apply jobs, it applies only to the ones you check and confirm |

Jobs come from company job boards plus the community-maintained [SimplifyJobs](https://github.com/SimplifyJobs) internship lists. Apply Kit learns new company boards as it sees them.

## Safety

- Apply Kit's button clicks go through a guard that blocks final-submit buttons ("Submit", "Submit application", "Finish" and similar). The only exception is Handshake quick apply, for the jobs you checked and confirmed.
- If you save one password for job sites, the copy on your computer is encrypted with your operating system's keychain. It's sent only to the Workday sites where Apply Kit signs you in or creates your account. If you pick "Ask me each time", nothing is stored.
- On its own, the app connects only to the job sites above and to GitHub (job lists and app updates). Job pages you open in the browser can load their own resources, such as Lever's robot check, like any website.

## For developers

```bash
npm install
npm start          # run from source
npm test           # unit tests (Node's built-in test runner)
npm run dist:win   # build the Windows installer into dist/
```

- `scripts/run-one.js <jobId>`: fill one live posting in a visible browser and print what happened.
- `scripts/e2e-ship.js <dataDir>`: two-pass live test of the real app. It fills several jobs, answers new questions, then fills them again and checks that no answered question is asked again. Essays are per application, so they're allowed.

Electron + plain JavaScript UI. `playwright-core` drives the browser already on your computer, and all data lives in Electron's user-data folder.

## License

[MIT](LICENSE)
