const fs = require('fs');
const path = require('path');
const vm = require('vm');

const root = path.resolve(__dirname, '..');
const context = { console, URL, DataView, Uint8Array, ArrayBuffer, atob, globalThis: null };
context.globalThis = context;
vm.createContext(context);
vm.runInContext(fs.readFileSync(path.join(root, 'extension', 'match.js'), 'utf8'), context);

const { precheck, classify, frameIsReadReceipt } = context.SeenlessMatch;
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
check('send create passes', precheck('https://api.x.com/graphql/abc/SendMessageCreateMutation', 'POST', page).action, 'pass');
check('send event inspects', precheck('https://api.x.com/graphql/abc/SendMessageEventMutation', 'POST', page).action, 'inspect');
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
function thriftStruct(fields) {
  const parts = [];
  for (const field of fields) {
    parts.push(Buffer.from([field.type, (field.id >> 8) & 255, field.id & 255]));
    parts.push(field.body);
  }
  parts.push(Buffer.from([0]));
  return Buffer.concat(parts);
}

const readFrame = thriftStruct([
  {
    type: 12,
    id: 1,
    body: thriftStruct([
      { type: 12, id: 7, body: thriftStruct([{ type: 12, id: 12, body: thriftStruct([]) }]) },
    ]),
  },
]);
const messageFrame = thriftStruct([
  {
    type: 12,
    id: 1,
    body: thriftStruct([
      { type: 12, id: 7, body: thriftStruct([{ type: 12, id: 1, body: thriftStruct([]) }]) },
    ]),
  },
]);
check('x chat frame blocks', frameIsReadReceipt(readFrame) ? 'block' : 'pass', 'block');
check('x chat message frame passes', frameIsReadReceipt(messageFrame) ? 'block' : 'pass', 'pass');

function thriftString(value) {
  const body = Buffer.from(String(value));
  const len = Buffer.alloc(4);
  len.writeInt32BE(body.length);
  return Buffer.concat([len, body]);
}

const rawRead = thriftStruct([
  { type: 11, id: 4, body: thriftString('1632625958758019072-2133270029341011970') },
  {
    type: 12,
    id: 7,
    body: thriftStruct([
      { type: 12, id: 12, body: thriftStruct([{ type: 11, id: 1, body: thriftString('99') }]) },
    ]),
  },
]);
const rawMessage = thriftStruct([
  {
    type: 12,
    id: 7,
    body: thriftStruct([
      { type: 12, id: 1, body: thriftStruct([{ type: 11, id: 100, body: thriftString('cipher') }]) },
    ]),
  },
]);
check('raw read event blocks', frameIsReadReceipt(rawRead) ? 'block' : 'pass', 'block');
check('raw read shape', context.SeenlessMatch.frameShape(rawRead).includes('7>12') ? 'yes' : 'no', 'yes');
check('raw message event passes', frameIsReadReceipt(rawMessage) ? 'block' : 'pass', 'pass');
check(
  'encoded read event blocks',
  classify(
    'https://api.x.com/graphql/G7WwJGKvTBVb-BXhZNSVMw/SendMessageEventMutation',
    'POST',
    JSON.stringify({ operationName: 'SendMessageEventMutation', variables: { encoded_message_event: rawRead.toString('base64') } }),
    'https://x.com/i/chat/1'
  ),
  'x-chat-read'
);
check(
  'encoded message event passes',
  classify(
    'https://api.x.com/graphql/G7WwJGKvTBVb-BXhZNSVMw/SendMessageEventMutation',
    'POST',
    JSON.stringify({ operationName: 'SendMessageEventMutation', variables: { encoded_message_event: rawMessage.toString('base64') } }),
    'https://x.com/i/chat/1'
  ),
  null
);

// The event exactly as X's web client builds it: field ids and types read from its chat bundle.
function thriftI64(value) {
  const out = Buffer.alloc(8);
  out.writeBigInt64BE(BigInt(value));
  return out;
}
function thriftList(structs) {
  const head = Buffer.alloc(5);
  head[0] = 12;
  head.writeInt32BE(structs.length, 1);
  return Buffer.concat([head, ...structs]);
}
function clientEvent(detailId, detailBody) {
  return thriftStruct([
    { type: 11, id: 2, body: thriftString('0c6f6f9c-63a7-4b6e-9d0f-6f5a8f2f0c11') },
    { type: 11, id: 3, body: thriftString('1632625958758019072') },
    { type: 11, id: 4, body: thriftString('1632625958758019072-2133270029341011970') },
    { type: 11, id: 5, body: thriftString(`eyJhbGciOiJFUzI1NiJ9.${'t'.repeat(300)}.${'s'.repeat(86)}`) },
    { type: 11, id: 6, body: thriftString('1797452040000') },
    { type: 12, id: 7, body: thriftStruct([{ type: 12, id: detailId, body: detailBody }]) },
    {
      type: 12,
      id: 9,
      body: thriftStruct([
        { type: 11, id: 1, body: thriftString('A'.repeat(86)) },
        { type: 11, id: 2, body: thriftString('1797000000000') },
        { type: 11, id: 3, body: thriftString('7') },
        { type: 11, id: 4, body: thriftString(`MFkwEwYHKoZIzj0CAQYI${'k'.repeat(104)}`) },
        {
          type: 15,
          id: 5,
          body: thriftList([
            thriftStruct([
              { type: 11, id: 1, body: thriftString('1632625958758019072') },
              { type: 11, id: 2, body: thriftString('1797000000000') },
            ]),
          ]),
        },
      ]),
    },
  ]);
}
const seenBody = thriftStruct([
  { type: 11, id: 1, body: thriftString('2133270029341099999') },
  { type: 10, id: 2, body: thriftI64(1797452040000) },
]);
const pinBody = thriftStruct([{ type: 11, id: 1, body: thriftString('2133270029341099999') }]);
const seenUrl = 'https://api.x.com/graphql/G7WwJGKvTBVb-BXhZNSVMw/SendMessageEventMutation';
const seenDoc = 'mutation SendMessageEventMutation($encoded_message_event: String!) { xchat_send_message_event(encoded_message_event: $encoded_message_event, safety_level: XChat) { __typename encoded_message_event error_code } }';
function clientRequestBody(event, urlSafe) {
  const encoded = urlSafe ? event.toString('base64url') : event.toString('base64');
  const json = JSON.stringify({
    operationName: 'SendMessageEventMutation',
    variables: { encoded_message_event: encoded },
    query: seenDoc,
  });
  return new TextDecoder().decode(new Int8Array(Buffer.from(json)));
}
check('client seen event blocks', classify(seenUrl, 'POST', clientRequestBody(clientEvent(12, seenBody)), 'https://x.com/i/chat/1'), 'x-chat-read');
check('client seen event blocks urlsafe', classify(seenUrl, 'POST', clientRequestBody(clientEvent(12, seenBody), true), 'https://x.com/i/chat/1'), 'x-chat-read');
check('client unread event passes', classify(seenUrl, 'POST', clientRequestBody(clientEvent(13, pinBody)), 'https://x.com/i/chat/1'), null);
check('client pin event passes', classify(seenUrl, 'POST', clientRequestBody(clientEvent(17, pinBody)), 'https://x.com/i/chat/1'), null);
check('requests seen blocks', precheck('https://api.x.com/graphql/abc/MarkMessageRequestsSeenMutation', 'POST', page).rule, 'x-graphql-read');
check('token mutation passes', precheck('https://api.x.com/graphql/Qh3fZRjPPtPoHYR_2sCZsA/GenerateXChatTokenMutation', 'POST', page).action, 'pass');

const { seenInfoFromBody, laterThan } = context.SeenlessMatch;
const heldInfo = seenInfoFromBody(clientRequestBody(clientEvent(12, seenBody)));
check('seen info conversation', heldInfo && heldInfo.conversation, '1632625958758019072-2133270029341011970');
check('seen info until', heldInfo && heldInfo.until, '2133270029341099999');
check('seen info ignores pin', seenInfoFromBody(clientRequestBody(clientEvent(17, pinBody))), null);
check('newer sequence', laterThan('2133270029341100000', '2133270029341099999'), true);
check('same sequence', laterThan('2133270029341099999', '2133270029341099999'), false);
check('older sequence', laterThan('999', '2133270029341099999'), false);

function networkBlocked(url) {
  return rules.some((rule) => new RegExp(rule.condition.regexFilter).test(url));
}
check('network rule blocks seen', networkBlocked(seenUrl) ? 'block' : 'pass', 'block');
check('network rule passes send', networkBlocked('https://api.x.com/graphql/TWRPP7gnKwV_R8-tE-Dd3Q/SendMessageCreateMutation') ? 'block' : 'pass', 'pass');
check('network rule passes history', networkBlocked('https://api.x.com/graphql/OaSNyAhxUZ9AaW2z9cC26A/GetMessageEventsPageQuery') ? 'block' : 'pass', 'pass');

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
