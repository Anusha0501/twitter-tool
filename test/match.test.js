const fs = require('fs');
const path = require('path');
const vm = require('vm');

const root = path.resolve(__dirname, '..');
const context = { console, URL, globalThis: null };
context.globalThis = context;
vm.createContext(context);
vm.runInContext(fs.readFileSync(path.join(root, 'extension', 'match.js'), 'utf8'), context);

const { precheck, classify } = context.SeenlessMatch;
let failed = 0;

function check(name, actual, expected) {
  const ok = actual === expected;
  if (!ok) {
    failed += 1;
    console.error(`FAIL ${name}: expected ${expected}, got ${actual}`);
  }
}

const page = 'https://x.com/messages';
check('mark read post', precheck('https://x.com/i/api/1.1/dm/conversation/123/mark_read.json', 'POST', page).rule, 'x-mark-read');
check('mark read get passes', precheck('https://x.com/i/api/1.1/dm/conversation/123/mark_read.json', 'GET', page).action, 'pass');
check('api twitter mark read', precheck('https://api.twitter.com/1.1/dm/conversation/abc/mark_read.json?x=1', 'POST', page).rule, 'x-mark-read');
check('last seen', precheck('https://x.com/i/api/1.1/dm/conversation/abc/update_last_seen_event_id.json', 'POST', page).rule, 'x-last-seen');
check('x chat read', precheck('https://api.x.com/2/chat/conversations/1895/read', 'POST', 'https://x.com/i/chat').rule, 'x-chat-read');
check('x chat message passes', precheck('https://api.x.com/2/chat/conversations/1895/messages', 'POST', 'https://x.com/i/chat').action, 'pass');
check(
  'x chat body',
  classify('https://api.x.com/graphql/abc', 'POST', '{"seen_until_sequence_id":"9"}', 'https://x.com/i/chat'),
  'x-chat-read'
);
check('send mutation passes', precheck('https://x.com/i/api/graphql/abc/SendMessageMutation', 'POST', page).action, 'pass');
check('graphql read blocks', precheck('https://x.com/i/api/graphql/abc/DMMarkReadMutation', 'POST', page).rule, 'x-graphql-read');
check('unseen count passes', precheck('https://x.com/i/api/graphql/abc/UnseenConversationCount', 'POST', page).action, 'pass');
check('graphql without name inspects', precheck('https://x.com/i/api/graphql/abc', 'POST', page).action, 'inspect');
check(
  'body operation blocks',
  classify('https://x.com/i/api/graphql/abc', 'POST', '{"operationName":"MarkConversationRead","variables":{}}', page),
  'x-chat-read'
);
check(
  'body send passes',
  classify('https://x.com/i/api/graphql/abc', 'POST', '{"operationName":"SendMessageMutation"}', page),
  null
);
check('other host passes', precheck('https://example.com/dm/conversation/1/mark_read.json', 'POST', 'https://example.com/').action, 'pass');

const linkedin = 'https://www.linkedin.com/messaging/';
check(
  'linkedin seen url',
  precheck('https://www.linkedin.com/voyager/api/voyagerMessagingDashMessengerSeenReceipts?action=markSeen', 'POST', linkedin).rule,
  'li-seen-receipt'
);
check(
  'linkedin read patch',
  classify('https://www.linkedin.com/voyager/api/messaging/conversations/abc', 'POST', '{"patch":{"$set":{"read":true}}}', linkedin),
  'li-mark-read'
);
check(
  'linkedin send stays',
  classify('https://www.linkedin.com/voyager/api/messaging/conversations/abc', 'POST', '{"text":"hello","read":true}', linkedin),
  null
);
check('inbox fetch passes', precheck('https://x.com/i/api/1.1/dm/inbox_timeline/trusted.json', 'POST', page).action, 'pass');

const manifest = JSON.parse(fs.readFileSync(path.join(root, 'extension', 'manifest.json'), 'utf8'));
const rules = JSON.parse(fs.readFileSync(path.join(root, 'extension', 'rules.json'), 'utf8'));
if (manifest.manifest_version !== 3) {
  failed += 1;
  console.error('FAIL manifest version');
}
const ids = new Set(rules.map((rule) => rule.id));
if (ids.size !== rules.length) {
  failed += 1;
  console.error('FAIL duplicate rule ids');
}

if (failed) {
  console.error(`${failed} failed`);
  process.exit(1);
}
console.log('match tests passed');
