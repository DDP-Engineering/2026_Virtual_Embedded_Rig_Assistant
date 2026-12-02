"""Offline unit tests for the checked-in ST. Run: python conveyor-plc/tests/test_conveyor.py"""
import hashlib
import io
from pathlib import Path
import re
import sys
import unittest
from datetime import datetime, timezone

HERE = Path(__file__).resolve().parent
PROGRAM = HERE.parent / 'program'
CYCLE = 10  # ms, test model only; not a target task configuration
SOURCES = ('E_LineState.st', 'GVL_IO.st', 'GVL_HMI.st', 'PRG_ConveyorLine.st')


class Tokens:
    """Strict grammar for only the constructs in this application; no fallback."""
    token = re.compile(r'T#[0-9]+(?:ms|s)\b|[A-Za-z_][A-Za-z_0-9]*|:=|<>|[().,;:=]')

    def __init__(self, source):
        source = re.sub(r'\(\*.*?\*\)', ' ', source, flags=re.S)
        self.items = []
        pos = 0
        while pos < len(source):
            if source[pos].isspace():
                pos += 1
                continue
            match = self.token.match(source, pos)
            if not match:
                raise ValueError(f'Unsupported token near {source[pos:pos+30]!r}')
            self.items.append(match[0].upper())
            pos = match.end()
        self.items.append('<EOF>')
        self.i = 0

    def peek(self, ahead=0):
        return self.items[min(self.i + ahead, len(self.items)-1)]

    def pop(self):
        value = self.peek()
        if value == '<EOF>':
            raise ValueError('Unexpected end of ST')
        self.i += 1
        return value

    def need(self, value):
        if self.pop() != value:
            raise ValueError(f'Expected {value}, got {self.items[self.i-1]}')

    def take(self, value):
        if self.peek() != value:
            return False
        self.pop()
        return True

    def ident(self):
        value = self.pop()
        if not re.fullmatch(r'[A-Z_][A-Z_0-9]*', value):
            raise ValueError(f'Expected identifier, got {value}')
        return value

    def names(self):
        result = [self.ident()]
        while self.take(','):
            result.append(self.ident())
        return result

    def declarations(self):
        result = []
        while not self.take('END_VAR'):
            names = self.names()
            self.need(':')
            kind = self.ident()
            init = self.ident() if self.take(':=') else None
            self.need(';')
            result.extend((name, kind, init) for name in names)
        return result

    def expr(self, minimum=0):
        if self.take('NOT'):
            node = ('NOT', self.expr(4))
        elif self.take('('):
            node = self.expr()
            self.need(')')
        else:
            name = self.ident()
            if self.take('.'):
                name += '.' + self.ident()
            node = ('GET', name)
        precedence = {'OR': 1, 'AND': 2, '=': 3, '<>': 3}
        while precedence.get(self.peek(), -1) >= minimum:
            op = self.pop()
            node = (op, node, self.expr(precedence[op] + 1))
        return node

    def block(self, end, case=False):
        nodes = []
        while self.peek() not in end and not (case and self.peek(1) == ':'):
            if self.take('IF'):
                condition = self.expr()
                self.need('THEN')
                yes = self.block({'ELSE', 'END_IF'})
                no = self.block({'END_IF'}) if self.take('ELSE') else []
                self.need('END_IF')
                nodes.append(('IF', condition, yes, no))
            elif self.take('CASE'):
                selector = self.expr()
                self.need('OF')
                arms = {}
                while self.peek() not in {'ELSE', 'END_CASE'}:
                    label = self.ident()
                    if label in arms:
                        raise ValueError(f'Duplicate CASE label {label}')
                    self.need(':')
                    arms[label] = self.block({'ELSE', 'END_CASE'}, case=True)
                other = self.block({'END_CASE'}) if self.take('ELSE') else []
                self.need('END_CASE')
                nodes.append(('CASE', selector, arms, other))
            else:
                name = self.ident()
                if self.take(':='):
                    nodes.append(('SET', name, self.expr()))
                else:
                    self.need('(')
                    self.need('IN')
                    self.need(':=')
                    signal = self.expr()
                    self.need(',')
                    self.need('PT')
                    self.need(':=')
                    m = re.fullmatch(r'T#(\d+)(MS|S)', self.pop())
                    if not m:
                        raise ValueError('Unsupported TON duration')
                    self.need(')')
                    nodes.append(('TON', name, signal, int(m[1]) * (1000 if m[2] == 'S' else 1)))
            self.need(';')
        return nodes

    def finish(self):
        if self.peek() != '<EOF>':
            raise ValueError(f'Unexpected trailing ST: {self.peek()}')


class Scan:
    """Parse all four ST units and execute their assignments/branches per scan."""

    def __init__(self, texts):
        enum, inputs, hmi, program = map(Tokens, texts)
        enum.need('TYPE')
        kind = enum.ident()
        enum.need(':')
        enum.need('(')
        values = enum.names()
        enum.need(')')
        enum.need(';')
        enum.need('END_TYPE')
        enum.finish()
        self.constants = {name: name for name in values} | {'TRUE': True, 'FALSE': False}
        self.data, self.types, self.timers = {}, {}, {}
        initial = {'BOOL': (False, (False, True)), kind: (values[0], tuple(values))}
        for unit in (inputs, hmi, program):
            if unit is program:
                unit.need('PROGRAM')
                unit.need('PRG_CONVEYORLINE')
                unit.need('VAR')
            else:
                unit.need('VAR_GLOBAL')
            for name, datatype, init in unit.declarations():
                if name in self.types or name in self.constants:
                    raise ValueError(f'Duplicate symbol {name}')
                self.types[name] = datatype
                if datatype == 'TON' and init is None:
                    self.timers[name] = None
                    # TON.Q is parsed as a field read, not a writable stimulus.
                    self.data[name + '.Q'] = False
                else:
                    default, allowed = initial[datatype]
                    self.data[name] = self.constants[init] if init else default
                    if self.data[name] not in allowed:
                        raise ValueError(f'Invalid initializer for {name}')
            if unit is not program:
                unit.finish()
        self.body = program.block({'END_PROGRAM'})
        program.need('END_PROGRAM')
        program.finish()
        self.now = 0

    def get(self, name):
        return self.constants[name] if name in self.constants else self.data[name]

    def expr(self, node):
        op, first, *rest = node
        if op == 'GET':
            return self.get(first)
        left = self.expr(first)
        if op == 'NOT':
            return not left
        right = self.expr(rest[0])
        if op == 'AND':
            return left and right
        if op == 'OR':
            return left or right
        return left == right if op == '=' else left != right

    def execute(self, nodes):
        for op, *args in nodes:
            if op == 'SET':
                name, value = args
                if name not in self.types or name in self.timers:
                    raise ValueError(f'Invalid assignment to {name}')
                self.data[name] = self.expr(value)
            elif op == 'IF':
                condition, yes, no = args
                self.execute(yes if self.expr(condition) else no)
            elif op == 'CASE':
                selector, arms, other = args
                self.execute(arms.get(self.expr(selector), other))
            elif op == 'TON':
                name, signal, preset = args
                start = self.timers[name]
                if not self.expr(signal):
                    start = None
                elif start is None:
                    start = self.now
                self.timers[name] = start
                self.data[name + '.Q'] = start is not None and self.now - start >= preset
            else:
                raise ValueError(f'Unsupported instruction {op}')

    def step(self, **stimuli):
        for tag, value in stimuli.items():
            name = tag.upper()
            if self.types.get(name) != 'BOOL' or type(value) is not bool or not (
                name.startswith('DI_') or name in {'HMI_AUTOSELECT', 'HMI_FAULTRESET'}
            ):
                raise ValueError(f'Not a Boolean test stimulus: {tag}')
            self.data[name] = value
        self.execute(self.body)
        self.now += CYCLE


class ConveyorTests(unittest.TestCase):
    def setUp(self):
        self.plc = Scan(TEXTS)
        self.scan(DI_StopOK=True, DI_SafetyOK=True, HMI_AutoSelect=True)
        self.outputs(False, False)

    def scan(self, **signals):
        self.plc.step(**signals)

    def expect(self, **expected):
        for tag, value in expected.items():
            seen = self.plc.get(tag.upper())
            self.assertEqual(value, seen, f'{tag}: expected {value}, observed {seen} at simulated t={self.plc.now-CYCLE} ms')

    def outputs(self, cv1, cv2):
        self.expect(DO_CV1Contactor=cv1, DO_CV2Contactor=cv2)

    def start_line(self):
        self.scan(DI_StartPB=True)
        self.outputs(False, True)
        self.scan(DI_StartPB=False, DI_CV2Running=True)
        self.outputs(True, True)

    def test_01_start_sequence(self):
        self.scan(DI_StartPB=True)
        self.outputs(False, True)
        self.expect(HMI_LineState='LINE_START_CV2')
        self.scan(DI_StartPB=False)
        for _ in range(10):
            self.outputs(False, True)
            self.scan()
        self.outputs(False, True)
        self.scan(DI_CV2Running=True)
        self.outputs(True, True)
        self.expect(HMI_LineState='LINE_RUN')

    def test_02_cv2_feedback_loss(self):
        self.start_line()
        self.scan(DI_CV2Running=False)
        self.outputs(False, False)
        self.expect(HMI_CV2FeedbackLost=True, HMI_LineState='LINE_IDLE')
        self.scan(DI_CV2Running=True)
        self.outputs(False, False)
        self.expect(HMI_CV2FeedbackLost=True)
        self.scan(DI_CV2Running=False, DI_StartPB=True)
        self.outputs(False, False)
        self.expect(HMI_CV2FeedbackLost=True)

    def test_03_persistent_jam(self):
        self.start_line()
        self.scan(DI_JamBlocked=True)
        for _ in range(200):  # observe 0..1990 ms; then scan at 2000 ms
            self.expect(HMI_JamFault=False)
            self.outputs(True, True)
            self.scan()
        for _ in range(2):  # observe 2000 and 2010 ms continuously blocked
            self.expect(HMI_JamFault=True)
            self.outputs(False, False)
            self.scan()
        self.scan(DI_JamBlocked=False)
        self.expect(HMI_JamFault=True)
        self.outputs(False, False)

    def test_04_short_jam(self):
        self.start_line()
        for _ in range(2):  # two 1990-ms interruptions, with a clear scan in between
            self.scan(DI_JamBlocked=True)
            for i in range(199):
                self.expect(HMI_JamFault=False)
                self.outputs(True, True)
                if i < 198:
                    self.scan()
            self.scan(DI_JamBlocked=False)
            self.expect(HMI_JamFault=False)
            self.outputs(True, True)

    def overload_case(self, motor):
        trip = f'DI_{motor}Trip'
        alarm = f'HMI_{motor}Overload'
        other = 'HMI_CV2Overload' if motor == 'CV1' else 'HMI_CV1Overload'
        self.start_line()
        self.scan(**{trip: True})
        self.outputs(False, False)
        self.expect(**{alarm: True, other: False}, HMI_CV2FeedbackLost=False)
        self.scan(HMI_FaultReset=True, DI_CV2Running=False)
        self.expect(**{alarm: True})
        self.scan(**{trip: False})  # held reset must not clear the latch
        self.expect(**{alarm: True})
        self.scan(HMI_FaultReset=False, DI_CV1Running=True)
        self.scan(HMI_FaultReset=True)  # fresh edge, but feedback still present
        self.expect(**{alarm: True})
        self.scan(HMI_FaultReset=False, DI_CV1Running=False)
        self.scan(HMI_FaultReset=True)
        self.expect(**{alarm: False}, HMI_CV2FeedbackLost=False)
        self.outputs(False, False)
        self.scan(HMI_FaultReset=False, DI_StartPB=True)
        self.outputs(False, True)
        self.scan(DI_StartPB=False, DI_CV2Running=True)
        self.outputs(True, True)

    def test_05_cv1_overload_and_reset(self):
        self.overload_case('CV1')

    def test_06_cv2_overload_and_reset(self):
        self.overload_case('CV2')

    def permissive_case(self, signal):
        self.scan(**{signal: False}, DI_StartPB=True)
        self.outputs(False, False)
        self.scan(**{signal: True})
        self.outputs(False, False)  # restoration with Start held
        self.scan(DI_StartPB=False)
        self.start_line()
        self.scan(**{signal: False}, DI_StartPB=True)
        self.outputs(False, False)
        self.expect(HMI_LineState='LINE_IDLE', HMI_CV2FeedbackLost=False)
        self.scan(DI_CV2Running=False)
        self.outputs(False, False)
        self.expect(HMI_CV2FeedbackLost=False)
        self.scan(**{signal: True})
        self.outputs(False, False)
        self.scan(DI_StartPB=False)
        self.start_line()

    def test_07_stop_permissive(self):
        self.permissive_case('DI_StopOK')

    def test_08_safety_status_permissive(self):
        self.permissive_case('DI_SafetyOK')


class Results(unittest.TextTestResult):
    def __init__(self, *args):
        super().__init__(*args)
        self.passed = []

    def addSuccess(self, test):
        super().addSuccess(test)
        self.passed.append(test)


CASES = {
    'test_01_start_sequence': 'CV2 commands first; CV1 waits for CV2 running feedback',
    'test_02_cv2_feedback_loss': 'CV2 feedback loss drops both commands and latches the fault',
    'test_03_persistent_jam': 'Persistent jam: clear through 1990 ms, trip at modeled 2000 ms and still tripped at 2010 ms',
    'test_04_short_jam': 'Two 1990 ms interruptions do not trip or accumulate time',
    'test_05_cv1_overload_and_reset': 'CV1 overload latch, rejected resets, accepted fresh reset, and restart',
    'test_06_cv2_overload_and_reset': 'CV2 overload latch, rejected resets, accepted fresh reset, and restart',
    'test_07_stop_permissive': 'Stop status inhibits start and drops commands; restoration with held Start does not restart',
    'test_08_safety_status_permissive': 'Safety status inhibits start and drops commands; restoration with held Start does not restart',
}


def main():
    global TEXTS
    data = [(PROGRAM / name).read_bytes() for name in SOURCES]
    TEXTS = [raw.decode('utf-8-sig') for raw in data]
    console = io.StringIO()
    suite = unittest.defaultTestLoader.loadTestsFromTestCase(ConveyorTests)
    result = unittest.TextTestRunner(stream=console, verbosity=2, resultclass=Results).run(suite)
    labels = {}
    for status, tests in [('PASS', result.passed), ('FAIL', [t for t, _ in result.failures]),
                          ('ERROR', [t for t, _ in result.errors]), ('SKIP', [t for t, _ in result.skipped])]:
        labels.update({t.id().split('.')[-1]: status for t in tests})
    passed = sum(labels.get(case) == 'PASS' for case in CASES)
    verdict = 'PASS' if passed == len(CASES) and result.wasSuccessful() else 'FAIL' if result.failures else 'INCOMPLETE'
    lines = ['# Conveyor PLC — offline commissioning unit-test report', '',
             f'**Overall: {verdict} ({passed}/{len(CASES)} passed)**', '',
             f'Run UTC: {datetime.now(timezone.utc).isoformat(timespec="seconds")}', '',
             'Method: the Python subset interpreter parses and executes the four checked-in ST units. '
             'Each test starts with fresh state in AUTO and stimulates only symbolic DI/HMI inputs. '
             f'The test clock advances by {CYCLE} ms per scan; modeled TON timing starts at the first scan '
             'that sees IN true. This is not a measurement of PLC task or field timing.', '',
             '| Test | Acceptance criterion | Result |', '|---|---|---|']
    for case, criterion in CASES.items():
        lines.append(f'| {case} | {criterion} | {labels.get(case, "NOT RUN")} |')
    lines += ['', '## Scope limits', '',
              'No vendor compiler or PLC runtime was used. No field I/O was accessed or forced. '
              'The permissive test checks only the standard-control response to DI_SafetyOK; '
              'it does not validate the independent safety system. Field wiring/polarity, actual stop '
              'and reaction times, feedback proving the required physical condition, and safety '
              'validation remain commissioning checks. Manual-mode behavior is outside this run.', '',
              '## Tested source (SHA-256)', '']
    lines.extend(f'- `program/{name}`: `{hashlib.sha256(raw).hexdigest()}`' for name, raw in zip(SOURCES, data))
    lines += ['', f'- `tests/test_conveyor.py`: `{hashlib.sha256(Path(__file__).read_bytes()).hexdigest()}`', '',
              '## Runner output', '', '```text', console.getvalue().rstrip(), '```', '']
    (HERE / 'commissioning-unit-test-report.md').write_text('\n'.join(lines), encoding='utf-8')
    print(console.getvalue(), end='')
    print(f'{verdict}: {passed}/{len(CASES)} passed; report: tests/commissioning-unit-test-report.md')
    return {'PASS': 0, 'FAIL': 1, 'INCOMPLETE': 2}[verdict]


if __name__ == '__main__':
    sys.exit(main())
