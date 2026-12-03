import { StreamAssembler } from '../../src/components/directline/StreamAssembler.js';
import {
    getStreamInfo, getThoughtTexts, getToolCallEvents,
    mergeAgenticSnapshot, mergeReasoningText,
} from '../../src/utils/streamingActivity.js';

// Test fixtures only; the public app does not import this module.
let nextTurn = 0;

export function createReplayActivities(profile, text) {
    const id = `replay-${++nextTurn}`;
    const answer = `This is a synthetic ${profile.title} reply to: ${text}`;
    if (!profile.enableStreaming) {
        return [
            { type: 'typing', text: 'Waiting for complete reply...', channelData: { streamType: 'informative' } },
            { type: 'message', id: `${id}-final`, text: answer },
        ];
    }
    const chunk = (value, sequence, streamId) => ({
        type: 'typing', text: value,
        channelData: { streamType: 'streaming', streamSequence: sequence, ...(streamId && { streamId }) },
    });
    const progress = profile.harness === 'ghcp' ? [
        { type: 'typing', entities: [{ type: 'thought', text: 'Plan the reply.' }] },
        { type: 'typing', entities: [{ type: 'toolCall', tool_call_id: id, tool_display_name: 'Demo lookup', status: 'started' }] },
        { type: 'typing', entities: [{ type: 'toolCall', tool_call_id: id, tool_display_name: 'Demo lookup', status: 'completed' }] },
    ] : [];
    const final = { type: 'message', id: `${id}-final`, text: answer, channelData: { streamType: 'final', streamId: id } };
    return [
        ...progress,
        { type: 'typing', text: 'Preparing a synthetic reply...', channelData: { streamType: 'informative' } },
        chunk(answer.slice(0, 18), 1),
        chunk(answer.slice(0, 38), 2, id),
        chunk(answer, 3, id),
        final,
        chunk('LATE CHUNK MUST NOT APPEAR', 4, id),
        { ...final, channelData: undefined },
    ];
}

export function createReplayReducer(profile) {
    const assembler = new StreamAssembler();
    const entries = new Map();
    const completedIds = new Set();
    let answer = { id: 'answer', text: '', isComplete: false };
    let concluded = false;
    let reasoning = '';

    return activity => {
        const events = [];
        const emit = (name, value) => events.push({ name, value });
        if (activity.id && completedIds.has(activity.id)) return events;
        if (profile.harness === 'ghcp') {
            const stream = getStreamInfo(activity);
            for (const text of getThoughtTexts(activity)) {
                reasoning = mergeReasoningText(reasoning, text, stream.chunkType);
                emit('reasoning', { text: reasoning, chunkType: stream.chunkType });
            }
            for (const tool of getToolCallEvents(activity)) emit('toolCall', tool);
            if (stream.streamType === 'informative') {
                emit('informative', { text: activity.text });
            } else if (!concluded && stream.streamType === 'streaming') {
                answer.text = mergeAgenticSnapshot(answer.text, activity.text, stream.chunkType);
                emit('messageChunk', answer);
            } else if (!concluded && activity.type === 'message') {
                concluded = true;
                answer.text = activity.text || '';
                answer.isComplete = true;
                emit(answer.text ? 'message' : 'streamCancelled', answer);
                if (activity.id) completedIds.add(activity.id);
            }
            return events;
        }

        const action = assembler.ingest(activity);
        if (action.type === 'streamStart' || action.type === 'streamUpdate') {
            let entry = entries.get(action.ref);
            if (!entry) {
                entry = { id: action.ref, text: '', isComplete: false };
                entries.set(action.ref, entry);
            }
            entry.text = action.text;
            emit('messageChunk', entry);
        } else if (action.type === 'streamFinal' || action.type === 'fallbackSplit') {
            answer = entries.get(action.ref);
            answer.text = action.text;
            answer.isComplete = true;
            emit('message', answer);
            if (activity.id) completedIds.add(activity.id);
            if (action.type === 'fallbackSplit') {
                emit('message', { id: activity.id, text: action.fallbackText, isComplete: true });
            }
        } else if (action.type === 'streamCancelled') {
            emit('streamCancelled', entries.get(action.ref));
        } else if (action.type === 'informative') {
            emit('informative', { text: activity.text });
        } else if (action.type === 'passthrough' && activity.type === 'message') {
            emit('message', { id: activity.id, text: activity.text || '', isComplete: true });
            if (activity.id) completedIds.add(activity.id);
        }
        return events;
    };
}

function pause(milliseconds, signal) {
    return new Promise((resolve, reject) => {
        if (signal?.aborted) return reject(signal.reason);
        const cancel = () => {
            clearTimeout(timer);
            reject(signal.reason);
        };
        const timer = setTimeout(() => {
            signal?.removeEventListener('abort', cancel);
            resolve();
        }, milliseconds);
        signal?.addEventListener('abort', cancel, { once: true });
    });
}

export async function replayTurn(profile, text, { signal, onEvent, scenario = 'success', delay = 180 }) {
    if (!text.trim()) throw new Error('Enter a message.');
    if (!['success', 'failure'].includes(scenario)) throw new Error(`Unknown replay scenario: ${scenario}`);
    const reduce = createReplayReducer(profile);
    let chunks = 0;
    for (const activity of createReplayActivities(profile, text)) {
        await pause(delay, signal);
        for (const event of reduce(activity)) {
            onEvent(event.name, event.value);
            if (event.name === 'messageChunk') chunks++;
        }
        if (scenario === 'failure' && (chunks === 2 || !profile.enableStreaming)) {
            throw new Error('Simulated transport failure. Start again or resend your message.');
        }
    }
}
