// Deliberately deterministic: the demo tests a real hand-off, not a model.
let prompt = '';
process.stdin.setEncoding('utf8');
for await (const part of process.stdin) prompt += part;
const headline = '雨停了，来交换一本书。';
const details = '周六 14:00 · 河岸书店 · 带一本旧书入场';
if (process.argv[2] === 'maker') {
  console.log('OFFICE_RECEIPT: ' + JSON.stringify({
    kind: 'deliver', evidence: headline + '\n' + details,
  }));
} else if (process.argv[2] === 'reviewer') {
  // Check that the actual delivery reached the second CLI, not just the brief.
  if (!prompt.includes(headline) || !prompt.includes(details)) throw Error('缺少本次交付原文');
  console.log('OFFICE_REVIEW: ' + JSON.stringify({
    verdict: 'pass', findings: '时间、地点、入场方式都在第二行。请你最后确认标题语气。'
  }));
} else {
  throw Error('Unknown demo role');
}
