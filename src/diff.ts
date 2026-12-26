interface Comparison {
  isHidden?: boolean;
  verdict: string;
  expectedOutput?: string;
  actualOutput?: string;
}

interface Line {
  side: '-' | '+';
  text: string;
}

// Keep the strings as plain text. The webview assigns them to textContent.
function display(line: string): string {
  if (!line) return '[blank line]';
  if (line.length > 500) return line.slice(0, 500) + '…';
  return line.replace(/[ \t]+$/, tail => tail.replace(/ /g, '·').replace(/\t/g, '→'));
}

function* lines(text: string) {
  let start = 0;
  while (start < text.length) {
    const end = text.indexOf('\n', start);
    if (end === -1) {
      yield text.slice(start);
      return;
    }
    yield text.slice(start, end).replace(/\r$/, '');
    start = end + 1;
  }
}

export function outputDiff(test: Comparison): Line[] {
  if (test.isHidden || !['WA', 'Wrong Answer'].includes(test.verdict) ||
      typeof test.expectedOutput !== 'string' || typeof test.actualOutput !== 'string') return [];
  const expected = lines(test.expectedOutput);
  const actual = lines(test.actualOutput);
  let left = expected.next().value;
  let right = actual.next().value;
  const changes: Line[] = [];
  while ((left !== undefined || right !== undefined) && changes.length < 40) {
    if (left === right) {
      left = expected.next().value;
      right = actual.next().value;
      continue;
    }
    if (left === '' && right !== undefined) {
      changes.push({ side: '-', text: display(left) });
      left = expected.next().value;
    } else if (right === '' && left !== undefined) {
      changes.push({ side: '+', text: display(right) });
      right = actual.next().value;
    } else {
      if (left !== undefined) changes.push({ side: '-', text: display(left) });
      if (right !== undefined && changes.length < 40) changes.push({ side: '+', text: display(right) });
      left = expected.next().value;
      right = actual.next().value;
    }
  }
  return changes;
}
