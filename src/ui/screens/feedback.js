// Feedback: tell the maker what broke or what's missing. Opens a pre-filled GitHub issue or an email; the
// main process builds the message (with the app version) so this page can't send anyone anywhere else.
window.Screens = window.Screens || {};
window.Screens.feedback = (() => {
  const { h, clear, toast } = UI;
  const TOPICS = ['Something broke or got stuck', 'A wrong answer was filled in', 'A site or job isn\'t supported', 'A feature I need', 'Something else'];

  async function render(root, api) {
    const opts = await api.feedback.options();
    const topic = h('select', TOPICS.map(t => h('option', { value: t }, t)));
    const site = h('input', { type: 'text', placeholder: 'Company or site, if it\'s about one (e.g. "Zoox on Lever")' });
    const text = h('textarea', { placeholder: 'What happened, and what did you expect? For a wrong answer, include the question and what it filled in.', style: 'min-height:140px' });
    const send = via => async () => {
      if (!text.value.trim()) { toast('Write a sentence or two about what happened first.', 'bad'); return; }
      const ok = await api.feedback.open(via, { topic: topic.value, site: site.value, text: text.value });
      toast(ok ? (via === 'github' ? 'Opened GitHub in your browser. Check it and click "Create".' : 'Opened your email app. Check it and click Send.') : 'Couldn\'t open that. Check that you have a browser or email app set up, then try again.', ok ? 'ok' : 'bad');
    };

    clear(root).append(
      h('h1', 'Feedback'),
      h('p.sub', 'This is an early version. Tell us what broke or what you need, and we\'ll use it to decide what to fix next.'),
      h('div.card',
        h('label', { style: 'display:block;margin-bottom:12px' }, h('div.small.muted', 'What is it about?'), topic),
        h('label', { style: 'display:block;margin-bottom:12px' }, h('div.small.muted', 'Company or site (optional)'), site),
        h('label', { style: 'display:block' }, h('div.small.muted', 'Details'), text),
        h('p.small.muted', 'Don\'t include passwords or personal details like your SSN, address or phone number. Your app version and computer type are added automatically.'),
        h('div.row', { style: 'margin-top:8px' },
          opts.github ? h('button.btn.primary', { onclick: send('github') }, 'Report on GitHub') : null,
          opts.email ? h('button.btn', { onclick: send('email') }, 'Email it instead') : null),
        opts.github ? h('p.small.muted', { style: 'margin:10px 0 0' }, 'GitHub reports are public and need a free GitHub account.' + (opts.email ? ' Choose email if you\'d rather keep it private.' : '')) : null),
      h('div.card',
        h('h2', { style: 'margin-top:0' }, 'What happens next'),
        h('p', { style: 'margin:0' }, 'Fixes arrive as updates. On Windows, Apply Kit downloads them by itself and installs them the next time you restart it. On a Mac, Settings → Check for updates will point you to the new version.')));
  }

  return { render };
})();
