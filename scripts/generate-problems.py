"""Generate the MIT-licensed JudgeForge starter bank."""
import argparse
import json
import math
import random
from collections import Counter, deque
from itertools import combinations
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1] / "problems"
rng = random.Random(74219)
N = 10000
M = 1000000
ARRAY = "First line: n. Second line: n space-separated integers."
BOUNDS = "1 <= n <= 10000, -1000000 <= each integer <= 1000000."
TEXT = "One line of lowercase English letters."
SIZE = "Length from 1 to 10000."
NUMBER = "Print one integer."


def array(a):
    return f"{len(a)}\n" + " ".join(map(str, a))


def numbers(n, low=-M, high=M):
    return [rng.randint(low, high) for _ in range(n)]


def cases(edge, maximum, *extra):
    return [edge, maximum, *extra, numbers(17), numbers(801)]


def emit(key, title, tier, topic, statement, fmt, constraints, sample, expected,
         hidden, solve, encode=array, output=NUMBER):
    def test(value):
        return dict(input=encode(value) + "\n", output=str(solve(value)) + "\n")

    example = test(sample)
    if example["output"] != str(expected) + "\n":
        raise AssertionError(f"{key}: sample mismatch")
    if len(hidden) not in (6, 7):
        raise AssertionError(f"{key}: hidden count")
    problem = dict(id=key, title=title, tier=tier, topic=topic, statement=statement,
                   inputFormat=fmt, outputFormat=output, constraints=constraints,
                   samples=[example], hiddenTests=list(map(test, hidden)))
    data = (json.dumps(problem, indent=2) + "\n").encode("utf-8")
    path = ROOT / (key + ".json")
    if args.check:
        if not path.exists() or path.read_bytes() != data:
            raise SystemExit(f"{key}: generated file differs")
    else:
        path.write_bytes(data)
    print(key)


def echoes(a):
    return sum(count == 2 for count in Counter(a).values())


def pairs(a):
    a = sorted(a)
    left, right = 0, len(a) - 1
    count = 0
    while left < right:
        if a[left] + a[right] < 0:
            left += 1
        else:
            count += right - left
            right -= 1
    return count


def window(a):
    last = {}
    start = best = 0
    for i, x in enumerate(a):
        start = max(start, last.get(x, -1) + 1)
        last[x] = i
        best = max(best, i - start + 1)
    return best


def capacity(case):
    days, weights = case
    low, high = max(weights), sum(weights)
    while low < high:
        mid = (low + high) // 2
        used, load = 1, 0
        for weight in weights:
            if load + weight > mid:
                used += 1
                load = 0
            load += weight
        if used <= days:
            high = mid
        else:
            low = mid + 1
    return low


def visits(intervals):
    count, last = 0, -1
    for start, end in sorted(intervals, key=lambda pair: pair[1]):
        if start > last:
            count += 1
            last = end
    return count


def lanterns(a):
    skip = take = 0
    for x in a:
        skip, take = max(skip, take), skip + x
    return max(skip, take)


def skyline(a):
    stack = []
    total = 0
    for x in a:
        while stack and stack[-1] <= x:
            stack.pop()
        total += len(stack)
        stack.append(x)
    return total


def route(case):
    n, edges = case
    graph = [[] for _ in range(n)]
    for a, b in edges:
        graph[a].append(b)
        graph[b].append(a)
    distance = [-1] * n
    distance[0] = 0
    queue = deque([0])
    while queue:
        u = queue.popleft()
        for v in graph[u]:
            if distance[v] == -1:
                distance[v] = distance[u] + 1
                queue.append(v)
    return distance[-1]


def bridges(a):
    # A jump of one or two positions earns the arrival value.
    previous, current = a[0], a[0]
    for x in a[1:]:
        previous, current = current, max(previous, current) + x
    return current


def brute_route(n, edges):
    def walk(node, seen):
        if node == n - 1:
            return 0
        neighbors = [b if a == node else a for a, b in edges if node in (a, b)]
        return min((1 + walk(v, seen | {v}) for v in neighbors if v not in seen),
                   default=n)
    result = walk(0, {0})
    return result if result < n else -1


def brute_bridges(a, i=0):
    if i == len(a) - 1:
        return a[i]
    return a[i] + max(brute_bridges(a, j) for j in range(i + 1, min(i + 3, len(a))))


def cross_check():
    for _ in range(100):
        n = rng.randint(1, 8)
        a = numbers(n, -8, 8)
        intervals = [sorted(numbers(2, 0, 6)) for _ in a]
        edges = [e for e in combinations(range(n), 2) if rng.randrange(3) == 0]
        brute = min(len(points) for k in range(8) for points in combinations(range(7), k)
                    if all(any(l <= p <= r for p in points) for l, r in intervals))
        assert visits(intervals) == brute
        assert lanterns(a) == max(sum(a[i] for i in range(n) if mask >> i & 1)
                                  for mask in range(1 << n) if not mask & (mask << 1))
        assert bridges(a) == brute_bridges(a)
        assert route((n, edges)) == brute_route(n, edges)
        days = rng.randint(1, n)
        weights = [abs(x) for x in a]
        assert capacity((days, weights)) == min(
            max(sum(weights[l:r]) for l, r in zip((0,) + cuts, cuts + (n,)))
            for cuts in combinations(range(1, n), days - 1))


def lines(rows):
    return "\n".join(f"{a} {b}" for a, b in rows)


def generate():
    common = ([0], [M] * N, [-M, M, 0], [1, 1, 1, 2, 2])
    emit("array-sum", "Array Sum", "Easy", "Arrays & Hashing", "Sum the integers.",
         ARRAY, BOUNDS, [2, 5, -1, 3], 9, cases(*common), sum)
    words = ["a", "z" * N, "level", "ab", *(
        "".join(rng.choices("abcdefghijklmnopqrstuvwxyz", k=k)) for k in (31, 900))]
    emit("reverse-text", "Reverse Text", "Easy", "Strings", "Reverse the letters.",
         TEXT, SIZE, "hello", "olleh", words, lambda s: s[::-1], str, "Print the reversed line.")
    emit("double-echo", "Double Echo", "Easy", "Arrays & Hashing",
         "Count distinct values occurring exactly twice.", ARRAY, BOUNDS, [4, 4, 3, 3, 3], 1,
         cases([0], list(range(N // 2)) * 2, [-M, -M], [0, 0, 0]), echoes)
    emit("tile-step", "Tile Step", "Easy", "Math / Number Theory",
         "Find the largest positive step dividing every absolute value. Print zero if all are zero.",
         ARRAY, BOUNDS, [0, -12, 18], 6, cases(*common), lambda a: math.gcd(*a))
    emit("warm-pairs", "Warm Pairs", "Medium", "Two Pointers",
         "Count index pairs i < j with a nonnegative sum.", ARRAY, BOUNDS,
         [-3, 0, 2, 3], 4, cases(*common), pairs)
    emit("clear-streak", "Clear Streak", "Medium", "Sliding Window",
         "Find the longest contiguous segment length with no repeated value.", ARRAY, BOUNDS,
         [2, 1, 2, 3], 3, cases([0], list(range(N)), [M, -M, M], [0] * 7), window)
    emit("roof-lines", "Roof Lines", "Medium", "Stacks / Queues",
         "Count pairs i < j where the height at i exceeds every height from i+1 through j.",
         ARRAY, BOUNDS, [4, 2, 3, 1], 4, cases([0], list(range(N, 0, -1)), [1, 1], [-M, M]), skyline)
    emit("lantern-row", "Lantern Row", "Medium", "Dynamic Programming",
         "Maximize the sum of selected values without selecting adjacent positions. Selecting none is allowed.",
         ARRAY, BOUNDS, [5, 8, 6], 11, cases(*common), lanterns)
    emit("river-hop", "River Hop", "Hard", "Dynamic Programming",
         "Start at the first position and finish at the last, advancing one or two positions per jump. "
         "Maximize the sum of visited values including both endpoints.", ARRAY, BOUNDS,
         [4, -9, 3, 2], 9, cases([0], [-M] * N, [M, M], [0, -5, 0]), bridges)
    loads = [(1, [0]), (1, [M] * N), (3, [0, M, 0]), (2, [7, 1, 7]),
             (4, numbers(30, 0, M)), (17, numbers(300, 0, M))]
    emit("dock-shifts", "Dock Shifts", "Hard", "Binary Search",
         "Ship crates in order over at most d days. Each day ships a contiguous block. "
         "Minimize the maximum daily weight.", "First line: n d. Second line: n weights.",
         "1 <= d <= n <= 10000, 0 <= weight <= 1000000.", (2, [3, 4, 2, 5]), 7,
         loads, capacity, lambda c: f"{len(c[1])} {c[0]}\n" + " ".join(map(str, c[1])))
    slots = [[(0, 0)], [(i, i) for i in range(N)], [(0, M), (M, M)], [(2, 4)] * 4,
             *[[sorted(numbers(2, 0, M)) for _ in range(k)] for k in (30, 500)]]
    emit("signal-rounds", "Signal Rounds", "Medium", "Greedy",
         "Choose the fewest integer times so every closed interval contains a chosen time.",
         "First line: n. Next n lines: start end.", "1 <= n <= 10000, 0 <= start <= end <= 1000000.",
         [(1, 3), (3, 5), (6, 7)], 2, slots, visits, lambda a: f"{len(a)}\n" + lines(a))
    graphs = [(1, []), (N, [(i, i + 1) for i in range(N - 1)] + [(i, i + 2) for i in range(N - 2)] + [(0, 3)] * 3),
              (2, []), (4, [(0, 1), (0, 2), (2, 3)]),
              *[(k, [rng.sample(range(k), 2) for _ in range(2 * k)]) for k in (17, 200)]]
    emit("relay-map", "Relay Map", "Medium", "Graphs / Trees",
         "Find the minimum number of undirected links from node 0 to node n-1. Print -1 if unreachable.",
         "First line: n m. Next m lines: two endpoints per link.",
         "1 <= n <= 10000, 0 <= m <= 20000. Nodes are numbered 0 to n-1. Repeated links allowed.",
         (4, [(0, 1), (1, 3), (0, 2)]), 2, graphs, route,
         lambda c: f"{c[0]} {len(c[1])}" + ("\n" + lines(c[1]) if c[1] else ""))


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--check", action="store_true")
    args = parser.parse_args()
    cross_check()
    generate()
