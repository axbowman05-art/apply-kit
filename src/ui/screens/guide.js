// How it works: what Apply Kit does on its own, what it still needs from you, and this version's limits.
// Readable before Setup is finished (app.js lets it through).
window.Screens = window.Screens || {};
window.Screens.guide = (() => {
  const { h, clear } = UI;
  const list = items => h('ul', { style: 'margin:6px 0 0;padding-left:20px;line-height:1.6' }, items.map(i => h('li', i)));
  const card = (title, ...kids) => h('div.card', h('h2', { style: 'margin-top:0' }, title), ...kids);

  function render(root, api, ctx) {
    clear(root).append(
      h('h1', 'How it works'),
      h('p.sub', 'Apply Kit does the busywork of an application. You stay in charge of what gets sent.'),

      card('The short version',
        list([
          'Setup (once): add your resume and answer the common questions. Apply Kit reads your resume to start.',
          'Jobs: Refresh finds open internships and jobs for your major and puts the most urgent first.',
          'Fill: pick jobs and Apply Kit opens each application in a browser window and fills it in.',
          'Review: required questions it couldn\'t answer show up here. Answer one once, and the same question fills itself next time (essays excepted).',
          'Submit: you look over each filled application and click Submit yourself.',
        ])),

      card('It isn\'t fully automatic',
        h('p', { style: 'margin-top:0' }, 'Apply Kit never presses the final Submit button for you. The only exception is Handshake quick apply, and only for the jobs you check and confirm. It also stops and asks you when it hits something it can\'t or shouldn\'t do on its own:'),
        list([
          'Signing in to a company\'s Workday site, unless you saved a job-site password in Setup (then Apply Kit can create the account and sign in itself), and typing any code a site emails you.',
          '"I\'m not a robot" checks.',
          'Essays and written answers. They\'re different for every company, so they\'re never reused.',
          'Required questions it hasn\'t seen before. Answer them in Review, and the same question fills itself on later applications when the site offers the same choice.',
          'Private questions like your SSN or bank details. Those are always left to you.',
        ]),
        h('p.small.muted', { style: 'margin:10px 0 0' }, 'Apply Kit isn\'t AI. It follows rules built from a small set of real applications, and it only fills answers you gave it in Setup, on your resume or in Review. It never makes up an answer. The one exception: if you leave "How did you hear about us?" blank, it picks Handshake, then a job board, then an online source.')),

      card('We\'ll ping you',
        h('p', { style: 'margin-top:0' }, 'When an application needs you or is ready to submit and Apply Kit isn\'t the window in front, it flashes in your taskbar (on a Mac, its Dock icon bounces) and shows a notification. Click it: a single application that\'s ready opens in its browser tab, and anything else opens Review.'),
        h('p', { style: 'margin-bottom:0' }, 'Don\'t leave a filled application sitting for long. Many sites sign you out after a while, and anything not yet submitted can be lost. You can turn pings off in Settings.')),

      card('Always check before you submit',
        h('p', { style: 'margin:0' }, 'Apply Kit can make mistakes, especially on a site it hasn\'t seen. Read each application before you click Submit. What you send is yours. If something was filled wrong, fix it in the browser and tell us on the Feedback tab.')),

      card('Limits of this first version (v0.1)',
        list([
          'It fills Greenhouse, Lever and Workday applications, and Handshake quick apply. Other sites (Ashby, iCIMS, Taleo and others) show "open yourself".',
          'It\'s built for US internships and entry-level jobs. Jobs it can tell are outside the US are hidden. A few with unclear locations may still show up.',
          'Job lists are strongest for engineering and for accounting/finance. Other majors may see fewer jobs at first. If a company you want uses Greenhouse, Lever or Workday, paste its careers link on the Jobs tab and Apply Kit will search it from then on.',
          'A remembered answer is reused only when the question is worded the same way.',
          'Some sites are slow. An application can take a few minutes to fill.',
          'Cover letters are never attached for you, because a letter is written for one company.',
          'It\'s been tested most on Windows. The Mac version is less tested, isn\'t signed by Apple, and doesn\'t update itself.',
        ]),
        h('p', { style: 'margin-bottom:0' }, 'This is an early version, and your feedback decides what gets fixed next. ',
          h('a', { href: '#feedback' }, 'Tell us what broke or what you need.'))));
  }

  return { render };
})();
