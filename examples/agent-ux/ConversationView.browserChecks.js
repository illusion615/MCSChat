import { ConversationView } from './ConversationView.js';

export function runConversationViewChecks(document) {
    const history = document.createElement('section');
    const view = new ConversationView(history);
    const checks = [];
    const check = (condition, name) => {
        if (!condition) throw new Error(name);
        checks.push(name);
    };

    view.beginTurn('User <img src=x>');
    view.handle('reasoning', { text: 'Checking the available' });
    view.handle('reasoning', { text: 'sources.' });
    view.handle('reasoning', { text: 'Checking the available sources.' });
    view.handle('informative', { kind: 'thought', text: 'Checking the available sources.' });
    check(history.querySelector('.work-thoughts').textContent === 'Checking the available sources.', 'Thought fragments merge without compatibility-event duplication');
    view.handle('toolCall', { id: 'tool-1', name: 'Lookup', status: 'started' });
    view.handle('toolCall', { id: 'tool-1', name: 'Lookup', status: 'completed' });
    check(history.querySelectorAll('.work-tool').length === 1 && history.querySelector('.work-tool').dataset.status === 'completed', 'Tool lifecycle updates one keyed row');
    const entry = { id: 'temporary', text: 'First chunk' };
    view.handle('messageChunk', entry);
    const bubble = history.querySelector('.message.agent');
    check(bubble.dataset.state === 'streaming' && !bubble.querySelector('.message-status').hidden, 'Incomplete answer exposes receiving state');
    check(!history.querySelector('.work').open, 'First answer automatically collapses progress');
    history.querySelector('.work-summary').click();
    entry.text = 'Cumulative answer';
    view.handle('messageChunk', entry);
    check(history.querySelector('.work').open, 'Manual expansion survives later chunks');
    entry.id = 'final';
    entry.text = 'Final answer';
    view.handle('message', entry);
    view.handle('message', { ...entry });
    check(history.querySelectorAll('.message.agent').length === 1 && history.querySelector('.message.agent') === bubble, 'Temporary/final identity aliases retain one answer bubble');
    check(bubble.querySelector('.message-text').textContent === 'Final answer' && bubble.querySelector('.message-status').hidden, 'Final answer removes receiving status');
    check(history.querySelector('.work').open, 'Completion preserves manual disclosure');
    check(Boolean(history.querySelector('.work').compareDocumentPosition(bubble) & 4), 'Progress stays before the answer');
    check(!history.querySelector('img') && history.querySelector('.message.user p').textContent === 'User <img src=x>', 'Message text cannot create HTML');
    check(!history.querySelector('.message-sender')
        && history.querySelector('.message.user').getAttribute('aria-label') === 'User message'
        && bubble.getAttribute('aria-label') === 'Agent message', 'Bubbles omit visible sender headers while preserving accessible labels');

    view.clear();
    view.beginTurn('Interrupt a reply');
    view.handle('toolCall', { id: 'pending', name: 'Lookup', status: 'started' });
    const partial = { id: 'partial', text: 'Incomplete text' };
    view.handle('messageChunk', partial);
    view.interrupt();
    view.handle('message', { ...partial, text: 'Late success must not replace partial text' });
    check(history.querySelector('.message.agent').dataset.state === 'interrupted'
        && history.querySelector('.message.agent p').textContent === 'Incomplete text'
        && !history.querySelector('.message.agent .message-status').hidden, 'Interrupted text stays visibly incomplete after late completion');
    check(history.querySelector('.work-tool').dataset.status === 'started', 'Response failure never fabricates tool completion');

    view.clear();
    view.beginTurn('Withdraw a reply');
    const cancelled = { id: 'temporary-cancelled', text: 'Withdrawn text' };
    view.handle('messageChunk', cancelled);
    cancelled.id = 'cancelled-final';
    view.handle('streamCancelled', cancelled);
    view.handle('messageChunk', cancelled);
    view.handle('messageChunk', { id: 'temporary-cancelled', text: 'Late clone' });
    check(history.querySelectorAll('.message.agent').length === 0, 'Withdrawal tombstones prevent late answer recreation');

    view.clear();
    view.beginTurn('Plain response');
    view.handle('message', { id: 'plain', text: 'No thought data supplied' });
    check(history.querySelector('.work-thoughts').hidden
        && !history.querySelector('.work-thoughts').textContent
        && history.querySelectorAll('.work-tool').length === 0, 'Thoughts and tools are never invented');
    view.handle('message', { text: 'Another ID-less message' });
    view.handle('message', { text: 'Another ID-less message' });
    check(history.querySelectorAll('.message.agent').length === 3, 'Distinct ID-less messages are not deduplicated by text');
    view.clear();
    check(history.children.length === 0, 'Reset clears view state and messages');

    view.beginTurn('**User Markdown stays literal**');
    history.querySelector('.work-summary').click();
    history.querySelector('.work-summary').click();
    view.handle('reasoning', { text: '**Thoughts stay literal** <b>not HTML</b>' });
    view.handle('messageChunk', { id: 'markdown', text: '   ' });
    check(history.querySelector('.work').open && history.querySelectorAll('.message.agent').length === 0,
        'Empty chunks do not collapse progress or create answer bubbles');
    const markdown = '# Heading\n\n**Bold** and *emphasis* with `inline code`.\n\n- Item one\n- Item two\n\n> Quote\n\n```js\nconst safe = "<tag>";\n```\n\n| A | B |\n| --- | --- |\n| 1 | 2 |\n\n[Docs](https://example.com/docs)';
    const rich = { id: 'markdown', text: markdown };
    view.handle('messageChunk', rich);
    const body = history.querySelector('.message.agent .message-text');
    check(!history.querySelector('.work').open, 'First non-empty body collapses even manually opened pre-answer progress');
    check(body.querySelector('h1')?.textContent === 'Heading' && body.querySelector('strong')?.textContent === 'Bold'
        && body.querySelectorAll('li').length === 2 && body.querySelector('blockquote') && body.querySelector('pre code')
        && body.querySelector('table'), 'Agent Markdown renders headings, emphasis, lists, quotes, code, and tables');
    check(!body.querySelector('a').hasAttribute('href') && body.querySelector('a').getAttribute('aria-disabled') === 'true',
        'Streaming Markdown links remain inactive');
    check(!history.querySelector('.message.user .message-text strong') && history.querySelector('.message.user p').textContent === '**User Markdown stays literal**'
        && !history.querySelector('.work-thoughts b'), 'User messages and thought content remain plain text');
    history.querySelector('.work-summary').click();
    view.handle('messageChunk', { ...rich, text: markdown + '\n\nMore text.' });
    check(history.querySelector('.work').open, 'Manual expansion after first body survives Markdown updates');
    view.handle('message', rich);
    const link = body.querySelector('a');
    check(link.getAttribute('href') === 'https://example.com/docs' && link.target === '_blank'
        && link.rel.includes('noopener') && link.rel.includes('noreferrer'), 'Final safe Markdown links open without opener access');
    view.handle('messageChunk', { ...rich, text: 'Late chunk must not disable final links' });
    check(body.querySelector('a')?.hasAttribute('href') && body.querySelector('h1')?.textContent === 'Heading',
        'Late chunks cannot overwrite completed Markdown or disable final links');
    check(history.querySelectorAll('.message.agent').length === 1 && body.querySelector('.message-table')?.tabIndex === 0,
        'Markdown updates preserve one answer and keyboard-scrollable tables');

    view.clear();
    view.beginTurn('Sanitize model HTML');
    view.handle('message', { id: 'unsafe', text: '<script>bad()</script><img src=x onerror=bad()><iframe src="https://example.com"></iframe><p id="configuration" style="position:fixed" onclick="bad()">Safe text</p><a href="javascript:bad()">Unsafe link</a>' });
    const sanitized = history.querySelector('.message.agent .message-text');
    check(!sanitized.querySelector('script,img,iframe,[style],[onclick],[id]') && !sanitized.querySelector('a')?.hasAttribute('href'),
        'Sanitization removes executable HTML, automatic media, styling, clobbering IDs, and unsafe URLs');

    view.clear();
    view.beginTurn('Stream a code fence');
    const fenced = { id: 'fenced', text: '```js' };
    view.handle('messageChunk', fenced);
    check(history.querySelector('.work').open, 'An empty code-fence prefix does not collapse progress before body text');
    fenced.text = '```js\nconst value = "<tag>';
    view.handle('messageChunk', fenced);
    check(history.querySelector('pre code')?.textContent.includes('<tag>') && !history.querySelector('tag')
        && !fenced.text.endsWith('```'), 'Unclosed code fences preserve code characters without changing streamed text');
    fenced.text = '```js\nconst value = "<tag>";\n```';
    view.handle('message', fenced);
    view.beginTurn('Stream a tilde fence');
    view.handle('messageChunk', { id: 'tilde', text: '~~~~txt\nliteral ``` inside code' });
    check(history.querySelector('.turn:last-child pre code')?.textContent.includes('literal ``` inside code'),
        'Tilde fences remain open across literal backticks');
    view.clear();
    view.beginTurn('Render a visible Markdown rule');
    view.handle('messageChunk', { id: 'rule', text: '---' });
    check(history.querySelector('hr') && !history.querySelector('.work').open,
        'Visible non-text Markdown body also triggers first-answer collapse');

    const purifier = globalThis.DOMPurify;
    let dependencyError = false;
    try {
        globalThis.DOMPurify = undefined;
        new ConversationView(history);
    } catch (error) {
        dependencyError = error.message.includes('Markdown libraries');
    } finally {
        globalThis.DOMPurify = purifier;
    }
    check(dependencyError, 'Missing Markdown sanitizer fails explicitly');
    view.clear();
    return { passed: checks.length, checks };
}
