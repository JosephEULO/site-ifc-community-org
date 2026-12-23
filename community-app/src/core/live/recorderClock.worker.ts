/** The recorder's clock (meetingRecorder.ts): one message with the milliseconds between ticks, then a tick each time. */
onmessage = (e: MessageEvent<number>) => { setInterval(() => (postMessage as (m: number) => void)(0), e.data); };
export {};
