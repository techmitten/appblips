// The made-up PDF in the Document studio's screenshots, laid out the same way
// as a document its AI writes.
import { readFileSync } from 'node:fs';
import { composePdf } from '../../src/lib/document/composePdf.js';
import { readSpec } from '../../src/lib/document/documentAi.js';

const SPEC = {
  title: 'Catering agreement', page_size: 'a4', accent: '#1d4ed8',
  blocks: [
    { type: 'heading', level: 1, text: 'Catering agreement' },
    { type: 'row', left: 'Hearth & Crumb Bakery', right: '12 May 2027' },
    { type: 'divider' },
    { type: 'heading', level: 2, text: 'What we will provide' },
    { type: 'paragraph', text: 'Hearth & Crumb will cater the summer garden party on Saturday 19 June 2027. We arrive at 10:00 to set up and serve from 12:00 until 16:00. All food is freshly baked on the day.' },
    { type: 'table', header: ['Item', 'Quantity', 'Price'], rows: [['Sourdough sandwiches', '60', '$240'], ['Seasonal fruit tarts', '40', '$180'], ['Coffee and tea', '60 cups', '$150'], ['Staff, two people', '6 hours', '$360']], column_align: ['left', 'right', 'right'] },
    { type: 'row', left: 'Total', right: '$930', bold: true },
    { type: 'heading', level: 2, text: 'Payment' },
    { type: 'paragraph', text: 'A deposit of $300 is due on 21 May 2027. The rest is due within 14 days of the event. Please pay by bank transfer and use your name as the reference.' },
    { type: 'heading', level: 2, text: 'Contact' },
    { type: 'paragraph', text: 'Questions? Call Maya on 555-0142 or write to maya@example.com. Outside office hours, call 555-0199.' },
    { type: 'heading', level: 2, text: 'Signature' },
    { type: 'paragraph', text: 'By signing below, you agree to the terms on both pages.' },
    { type: 'page_break' },
    { type: 'heading', level: 2, text: 'Terms' },
    { type: 'list', ordered: true, items: ['You can change the number of guests until 5 June 2027.', 'If you cancel before 1 June 2027, we return the deposit.', 'Tell us about any allergies at least one week before the event.', 'We bring our own tables, plates and cutlery and take them away afterwards.'] },
    { type: 'page_break' },
    { type: 'heading', level: 2, text: 'Directions' },
    { type: 'paragraph', text: 'Deliveries use the side gate on Mill Lane. Parking for one van is reserved from 09:30.' },
  ],
};

export const documentPdf = async () => ({
  name: 'Catering agreement.pdf',
  mimeType: 'application/pdf',
  buffer: Buffer.from(await composePdf(readSpec(SPEC), { loadFont: async (file) => new Uint8Array(readFileSync(new URL(`../../public/fonts/pdf/${file}`, import.meta.url))) })),
});

// What the faked AI answers, one reply per request: it reads the first page,
// then suggests changes to the texts it was sent.
const reply = (delta, finish) => `data: ${JSON.stringify({ choices: [{ delta, finish_reason: finish }] })}\n\ndata: [DONE]\n\n`;
const calls = (...list) => reply({ tool_calls: list.map(([name, args], index) => ({ index, id: `c${index}${name}`, type: 'function', function: { name, arguments: JSON.stringify(args) } })) }, 'tool_calls');

export async function fakeDocumentAi(page) {
  let turn = 0;
  await page.route('**/api/moderation', (route) => route.fulfill({ json: { allowed: true } }));
  await page.route('**/api/chat', (route) => {
    const body = route.request().postDataJSON();
    if (!body.stream) return route.fulfill({ json: { choices: [{ message: { content: 'allow' }, finish_reason: 'stop' }] } });
    turn += 1;
    let answer = reply({ content: 'I suggested moving the deposit date to 28 May 2027 and blacking out both phone numbers on page 1. Check each one, then accept or reject it.' }, 'stop');
    if (turn === 1) answer = calls(['read_pages', { pages: [1] }]);
    if (turn === 2) {
      const { texts } = JSON.parse(body.messages.at(-1).content).pages[0];
      const idOf = (part) => texts.find((item) => item.text.includes(part)).id;
      answer = calls(
        ['replace_text', { page: 1, id: idOf('21 May'), find: '21 May 2027', replace: '28 May 2027' }],
        ['redact', { page: 1, id: idOf('555-0142'), text: '555-0142' }],
        ['redact', { page: 1, id: idOf('555-0199'), text: '555-0199' }],
      );
    }
    return route.fulfill({ status: 200, contentType: 'text/event-stream', body: answer });
  });
}
