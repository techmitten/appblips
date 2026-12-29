// Run: node testing/testGalleryConfirm.js
// Confirming My images matches before a build (llm.js matchGalleryImages and
// the pause in generateAppCode; wording and helpers in galleryImages.js).
// Vite resolves the renderer's extensionless imports. Scripted API responses
// stand in for the AI provider, so no tokens are spent.
import assert from 'node:assert/strict';
import { createServer } from 'vite';

// My images is on (connectors.js reads this through safeStorage).
const connectorsOn = JSON.stringify({ images: { enabled: true, key: '' } });
globalThis.window = { localStorage: { length: 0, getItem: () => connectorsOn, setItem: () => {}, removeItem: () => {} } };

const server = await createServer({ configFile: false, server: { middlewareMode: true }, appType: 'custom' });
const savedFetch = globalThis.fetch;
try {
  const { generateAppCode } = await server.ssrLoadModule('/src/lib/llm.js');
  const {
    setActiveGallery, mightMentionGalleryImage, isImageApproval, imageApprovalText, buildImageConfirmReply,
  } = await server.ssrLoadModule('/src/lib/galleryImages.js');

  const lake = { hash: 'a'.repeat(64), name: 'mountain-lake-sunset.jpg', type: 'image/jpeg', width: 1280, height: 853, size: 1, note: 'Pixabay photo: mountain, lake' };
  const beach = { hash: 'b'.repeat(64), name: 'tropical-beach.jpg', type: 'image/jpeg', width: 1280, height: 853, size: 1, note: '' };
  setActiveGallery([lake, beach]);

  // Helpers.
  assert.equal(mightMentionGalleryImage('Use the mountain lake photo as the hero', [lake]), true);
  assert.equal(mightMentionGalleryImage('put tropical-beach in the footer', [beach]), true, 'a word of a name counts');
  assert.equal(mightMentionGalleryImage('Make the title red', [lake, beach]), false);
  assert.equal(mightMentionGalleryImage('Add a photo', []), false);
  for (const text of ['Yes, use mountain-lake-sunset.jpg.', 'yes', 'OK go ahead', 'Sounds good!']) assert.equal(isImageApproval(text), true, text);
  for (const text of ['no, the beach one', 'use tropical-beach instead', '']) assert.equal(isImageApproval(text), false, text);
  assert.equal(imageApprovalText([{ mentioned: 'a', image: 'x.jpg' }, { mentioned: 'b', image: 'x.jpg' }]), 'Yes, use x.jpg.');
  const { reply, allMatched } = buildImageConfirmReply([{ mentioned: 'the lake photo', image: lake.name }], [lake, beach]);
  assert.equal(allMatched, true);
  assert.match(reply, /“the lake photo” → \*\*mountain-lake-sunset\.jpg\*\*/);
  assert.match(reply, /Yes, use it/);
  const unclear = buildImageConfirmReply([{ mentioned: 'the city', image: '' }], [lake, beach]);
  assert.equal(unclear.allMatched, false);
  assert.match(unclear.reply, /no image in My images matches/);
  assert.match(unclear.reply, /tropical-beach\.jpg/);

  // The pipeline, with a scripted provider.
  const html = '<!DOCTYPE html><html><head><title>Test</title></head><body><h1>Hi</h1></body></html>';
  const call = (name, args) => ({ id: `call-${name}`, type: 'function', function: { name, arguments: JSON.stringify(args) } });
  let responses = [];
  let requests = [];
  globalThis.fetch = async (_url, options) => {
    requests.push(JSON.parse(options.body));
    const response = responses.shift();
    assert.ok(response, 'unexpected API request');
    return Response.json({ choices: [{ message: response }] });
  };
  const generate = (prompt, confirm, history = [], galleryCheckPrompt = null) => generateAppCode(
    prompt, null, history, null, 'both', null, false, false, null, false,
    { build: 'none' }, 'app', null, '', false, false, '', confirm, galleryCheckPrompt, true,
  );

  // A request naming an image stops for confirmation; the tool lists only real names.
  requests = [];
  responses = [{ tool_calls: [call('report_image_matches', { matches: [{ mentioned: 'the mountain lake photo', image: lake.name }] })] }];
  let result = await generate('Use the mountain lake photo as the hero background', true);
  assert.equal(result.editMode, 'clarify');
  assert.deepEqual(result.imageConfirm, { matches: [{ mentioned: 'the mountain lake photo', image: lake.name }], allMatched: true });
  assert.match(result.reply, /\*\*mountain-lake-sunset\.jpg\*\*/);
  assert.equal(requests.length, 1, 'nothing is built before the user approves');
  const tool = requests[0].tools[0].function;
  assert.equal(tool.name, 'report_image_matches');
  assert.deepEqual(tool.parameters.properties.matches.items.properties.image.enum, [lake.name, beach.name, '']);
  assert.match(requests[0].messages[0].content, /mountain-lake-sunset\.jpg \(note: Pixabay photo: mountain, lake\)/);

  // A name the provider makes up is never offered as a match.
  responses = [{ tool_calls: [call('report_image_matches', { matches: [{ mentioned: 'the city', image: 'city.jpg' }] })] }];
  result = await generate('Use the city image in the header', true);
  assert.deepEqual(result.imageConfirm.matches, [{ mentioned: 'the city', image: '' }]);
  assert.equal(result.imageConfirm.allMatched, false);

  // No image words: no check, straight to the build.
  requests = [];
  responses = [{ content: html }, { content: 'Made the title red.' }];
  result = await generate('Make the title red', true);
  assert.equal(result.editMode, 'full-generation');
  assert.ok(!requests.some((req) => req.tools?.some((t) => t.function.name === 'report_image_matches')));

  // Approved (App passes false): the build goes ahead without asking again.
  requests = [];
  responses = [{ content: html }, { content: 'Added the photo.' }];
  result = await generate('Yes, use mountain-lake-sunset.jpg.', false, [
    { role: 'user', content: 'Use the mountain lake photo as the hero background' },
    { role: 'assistant', content: 'Before I start, please check the image…' },
  ]);
  assert.equal(result.editMode, 'full-generation');
  assert.ok(!requests.some((req) => req.tools?.some((t) => t.function.name === 'report_image_matches')));

  // An answer to the confirmation is checked even without image words.
  requests = [];
  responses = [{ tool_calls: [call('report_image_matches', { matches: [{ mentioned: 'the beach one', image: beach.name }] })] }];
  result = await generate('no, the beach one', 'answer', [
    { role: 'user', content: 'Use the mountain lake photo as the hero background' },
    { role: 'assistant', content: 'Before I start, please check the image…' },
  ]);
  assert.equal(result.editMode, 'clarify');
  assert.equal(result.imageConfirm.matches[0].image, beach.name);

  // Click-to-edit / right-click Ask AI on a picture already on the page: the
  // request quotes its source (and so its file name), but only the typed
  // words are checked, so changing the image itself never asks.
  const quoted = 'Target element, as it appears in the source:\n```html\n<img src="images/mountain-lake-sunset.jpg" alt="mountain lake sunset">\n```\n\n'
    + 'Directly edit the image (<img>) with the image "images/mountain-lake-sunset.jpg": ';
  requests = [];
  responses = [{ content: html }, { content: 'Rounded the corners.' }];
  result = await generate(`${quoted}round its corners`, true, [], 'round its corners');
  assert.equal(result.editMode, 'full-generation');
  assert.ok(!requests.some((req) => req.tools?.some((t) => t.function.name === 'report_image_matches')),
    'an edit to the image on the page is not checked against My images');

  // Swapping it for another picture still asks, from the typed words only.
  requests = [];
  responses = [{ tool_calls: [call('report_image_matches', { matches: [{ mentioned: 'the tropical beach photo', image: beach.name }] })] }];
  result = await generate(`${quoted}use the tropical beach photo instead`, true, [], 'use the tropical beach photo instead');
  assert.equal(result.editMode, 'clarify');
  assert.equal(result.imageConfirm.matches[0].image, beach.name);
  assert.match(requests[0].messages[1].content, /Latest message: use the tropical beach photo instead$/);

  // The match check's instructions rule out edits to an image already on the page.
  assert.match(requests[0].messages[0].content, /already on the page without swapping in a different picture/);

  // The provider doesn't call the tool, or fails: build as usual.
  const matchCheckOffered = (request) => Boolean(request.tools?.some((t) => t.function.name === 'report_image_matches'));
  requests = [];
  responses = [{ content: 'no tool' }, { content: html }, { content: 'Done.' }];
  result = await generate('Add a hero image', true);
  assert.equal(result.editMode, 'full-generation');
  assert.deepEqual(requests.map(matchCheckOffered), [true, false, false]);
  const answering = globalThis.fetch;
  let refused = 0;
  globalThis.fetch = async (url, options) => {
    if (!matchCheckOffered(JSON.parse(options.body))) return answering(url, options);
    refused += 1;
    return Response.json({ error: 'tools are not supported' }, { status: 400 });
  };
  responses = [{ content: html }, { content: 'Done.' }];
  result = await generate('Add a hero image', true);
  assert.equal(refused, 1);
  assert.equal(result.editMode, 'full-generation');
  globalThis.fetch = answering;

  // An image attached to the chat (App.jsx adds it to My images first): the
  // build is told its path, and nothing is confirmed (confirm is false then).
  const photo = { hash: 'c'.repeat(64), name: 'shop-front.jpg', type: 'image/jpeg', width: 800, height: 600, size: 1, note: '' };
  setActiveGallery([lake, beach, photo]);
  requests = [];
  responses = [{ content: html }, { content: 'Added your photo.' }];
  const attachment = { dataUrl: 'data:image/jpeg;base64,AAAA', name: 'Shop Front.jpg', source: 'upload', galleryImage: photo };
  result = await generateAppCode(
    'Add this image to the hero', null, [], null, 'both', null, false, false, attachment, false,
    { build: 'none' }, 'app', null, '', false, false, '', false, null, true,
  );
  assert.equal(result.editMode, 'full-generation');
  const userMessage = requests[0].messages.at(-1).content;
  assert.ok(Array.isArray(userMessage), 'the image itself still goes along');
  assert.match(userMessage[0].text, /saved in My images as images\/shop-front\.jpg, 800×600/);
  assert.equal(userMessage[1].image_url.url, attachment.dataUrl);
  assert.match(requests[0].messages[0].content, /images\/shop-front\.jpg/, 'USER IMAGES lists it');
  // An image that couldn't be added: the AI is told so instead.
  requests = [];
  responses = [{ content: html }, { content: 'Done.' }];
  await generateAppCode(
    'Add this image to the hero', null, [], null, 'both', null, false, false, { ...attachment, galleryImage: undefined, galleryError: 'A project can have at most 25 images.' }, false,
    { build: 'none' }, 'app', null, '', false, false, '', false, null, true,
  );
  assert.match(requests[0].messages.at(-1).content[0].text, /couldn't be saved to My images \(A project can have at most 25 images\.\)/);

  // No images in My images: never asks.
  setActiveGallery([]);
  requests = [];
  responses = [{ content: html }, { content: 'Done.' }];
  result = await generate('Use the mountain lake photo', true);
  assert.equal(result.editMode, 'full-generation');
  assert.equal(responses.length, 0);

  console.log('testGalleryConfirm: all passed');
} finally {
  globalThis.fetch = savedFetch;
  await server.close();
}
