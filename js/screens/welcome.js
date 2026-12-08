// Welcome: the first screen on a new phone. No accounts, no sign-in:
//   #welcome        – pick how you'll use the app
//   #welcome/lead   – set up your team's scouting group on this phone
//   #welcome/scout  – your name, then scan your Lead's group code (or later)

import { h, icon, formField, formMessage, busy, topbar, wordmark } from '../ui.js';
import { installTip } from '../install.js';
import { createGroup, startSolo, checkNewGroup } from '../workspace.js';

export async function renderWelcome({ param }) {
  if (param === 'lead') return { el: leadForm() };
  if (param === 'scout') return { el: scoutForm() };
  const el = h('div', { class: 'screen welcome-screen' },
    h('section', { class: 'now welcome-hero', 'data-alliance': 'none' },
      h('div', { class: 'now-top' }, wordmark()),
      h('img', { class: 'welcome-logo', src: 'img/logo.png', alt: 'Vertex robotics team logo', width: '112', height: '112' }),
      h('h1', { class: 'now-hero', tabindex: '-1' }, 'Scouting that works with no signal'),
      h('p', { class: 'now-sub' }, 'Match scouting for VEX V5 teams. Every tap saves on the phone. Phones hand matches to each other by QR code, so it all works with no signal.')),
    h('main', { class: 'content' },
      await installTip({ first: true }),
      h('h2', { class: 'section-h' }, 'How will you use it?'),
      h('ul', { class: 'rows' },
        h('li', {}, h('a', { class: 'row', href: '#welcome/lead' },
          h('span', { class: 'row-lead row-lead-icon' }, icon('group', 22)),
          h('span', { class: 'row-main' }, h('span', { class: 'title' }, 'I run scouting for my team'),
            h('span', { class: 'sub' }, 'Pick the event, plan who watches what, collect everyone’s matches')),
          icon('next', 20))),
        h('li', {}, h('a', { class: 'row', href: '#welcome/scout' },
          h('span', { class: 'row-lead row-lead-icon' }, icon('account', 22)),
          h('span', { class: 'row-main' }, h('span', { class: 'title' }, 'I’m a scout'),
            h('span', { class: 'sub' }, 'Scout matches and hand them to your Lead, or scout on your own')),
          icon('next', 20)))),
      h('p', { class: 'plain fine-print' }, 'Not affiliated with VEX Robotics or the REC Foundation. Everything stays on this phone until you hand it over.')));
  return { el };
}

function leadForm() {
  const message = formMessage();
  const team = formField('Your team number', { type: 'text', autocomplete: 'off', autocapitalize: 'characters', maxlength: 8, placeholder: '1234A', class: 'input num-input' });
  const name = formField('Group name (optional)', { type: 'text', autocomplete: 'off', maxlength: 60, placeholder: 'e.g. Vertex Robotics' });
  const myName = formField('Your name', { type: 'text', autocomplete: 'nickname', autocapitalize: 'words', maxlength: 40 }, 'Shown to your scouts on the group code.');
  const go = h('button', { class: 'pill big block', type: 'submit' }, 'Set up my group', icon('next', 22));
  const form = h('form', { class: 'form', novalidate: true }, message.el, team.el, name.el, myName.el, h('div', { class: 'actions' }, go));
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const values = { teamNumber: team.input.value, name: name.input.value, myName: myName.input.value };
    const errors = checkNewGroup(values);
    team.setError(errors.teamNumber);
    name.setError(errors.name);
    myName.setError(errors.myName);
    if (Object.keys(errors).length) return;
    await busy(go, 'Setting up…', async () => {
      await createGroup(values);
      location.hash = '#home';
    });
  });
  return h('div', { class: 'screen' },
    topbar('Set up your group', '#welcome'),
    h('main', { class: 'content' },
      h('p', { class: 'plain' }, 'You’re the Lead: this phone keeps the plan and collects every scout’s matches. You can do it all with no signal; downloading an event from VEX Events is the only thing that needs some.'),
      form));
}

function scoutForm() {
  const message = formMessage();
  const myName = formField('Your name', { type: 'text', autocomplete: 'nickname', autocapitalize: 'words', maxlength: 40 }, 'Goes on every match you scout, so your Lead knows who saw what.');
  const team = formField('Your team number (optional)', { type: 'text', autocomplete: 'off', autocapitalize: 'characters', maxlength: 8, placeholder: '1234A', class: 'input num-input' });
  const join = h('button', { class: 'pill big block', type: 'submit', value: 'join' }, icon('qr', 22), 'Scan my Lead’s group code');
  const later = h('button', { class: 'pill secondary block', type: 'submit', value: 'later' }, 'Start scouting now, join later');
  const form = h('form', { class: 'form', novalidate: true }, message.el, myName.el, team.el, h('div', { class: 'actions' }, join, later));
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const choice = e.submitter?.value ?? 'later';
    const nameValue = myName.input.value.trim();
    if (!nameValue) return myName.setError('Enter your name, as your team knows you.');
    if (nameValue.length > 40) return myName.setError('Keep your name under 40 characters.');
    await busy(e.submitter ?? later, 'One moment…', async () => {
      await startSolo({ myName: nameValue, teamNumber: team.input.value });
      location.hash = choice === 'join' ? '#collect' : '#home';
    });
  });
  return h('div', { class: 'screen' },
    topbar('Scout', '#welcome'),
    h('main', { class: 'content' },
      h('p', { class: 'plain' }, 'Your Lead shows a group code on their phone. Scanning it brings the event, the schedule and your Assignments onto this phone, no signal needed.'),
      form));
}
