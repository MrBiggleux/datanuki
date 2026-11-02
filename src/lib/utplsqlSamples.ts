// Sortie réelle d'utPLSQL 3.2.3 (Oracle 23 Free) pour un package de tests fictif
// (`test_salary` : réussite, échec, erreur, test désactivé, contexte), rapport
// `ut_realtime_reporter` : un document XML par évènement ; suites lues par
// `ut_runner.get_suites_info` sur la même base. Partagés par les tests et la démo.

import type { Row } from './types';

export const SUITES_COLUMNS = [
  'OBJECT_OWNER',
  'OBJECT_NAME',
  'ITEM_NAME',
  'ITEM_DESCRIPTION',
  'ITEM_TYPE',
  'ITEM_LINE_NO',
  'PATH',
  'DISABLED_FLAG',
  'DISABLED_REASON',
  'TAGS',
];

const test = (
  name: string,
  description: string,
  line: number,
  path = 'hr.payroll.test_salary',
): Row => [
  'HR',
  'TEST_SALARY',
  name.toUpperCase(),
  description,
  'UT_TEST',
  line,
  `${path}.${name}`,
  0,
  null,
  null,
];

export const SUITES_ROWS: Row[] = [
  ['HR', 'HR', 'HR', null, 'UT_LOGICAL_SUITE', null, 'hr', 0, null, null],
  ['HR', 'PAYROLL', 'PAYROLL', null, 'UT_LOGICAL_SUITE', null, 'hr.payroll', 0, null, null],
  [
    'HR',
    'TEST_SALARY',
    'TEST_SALARY',
    'Salary rules',
    'UT_SUITE',
    2,
    'hr.payroll.test_salary',
    0,
    null,
    null,
  ],
  test('raise_ten', 'Raise of 10 percent', 5),
  test('raise_rounds', 'Raise rounds to cents', 8),
  test('employee_count', 'Count of employees', 11),
  test('broken', 'Broken test raises an error', 14),
  [
    'HR',
    'TEST_SALARY',
    'LATER',
    'Not ready yet',
    'UT_TEST',
    17,
    'hr.payroll.test_salary.later',
    1,
    'Waiting for the new grid',
    null,
  ],
  [
    'HR',
    'TEST_SALARY',
    'NEGATIVE',
    'negative raises',
    'UT_SUITE_CONTEXT',
    21,
    'hr.payroll.test_salary.negative',
    0,
    null,
    null,
  ],
  test('lowers', 'A negative raise lowers the salary', 24, 'hr.payroll.test_salary.negative'),
];

/** Code du package de tests (la démo l'affiche, « Ouvrir le code »). */
export const TEST_SALARY_SOURCE = `CREATE OR REPLACE PACKAGE test_salary AS
  --%suite(Salary rules)
  --%suitepath(hr.payroll)

  --%test(Raise of 10 percent)
  PROCEDURE raise_ten;

  --%test(Raise rounds to cents)
  PROCEDURE raise_rounds;

  --%test(Count of employees)
  PROCEDURE employee_count;

  --%test(Broken test raises an error)
  PROCEDURE broken;

  --%test(Not ready yet)
  --%disabled(Waiting for the new grid)
  PROCEDURE later;

  --%context(negative raises)
  --%name(negative)

  --%test(A negative raise lowers the salary)
  PROCEDURE lowers;

  --%endcontext
END test_salary;
/

CREATE OR REPLACE PACKAGE BODY test_salary AS
  PROCEDURE raise_ten IS
  BEGIN
    ut.expect(raise_salary(1000, 10)).to_equal(1100);
  END;

  PROCEDURE raise_rounds IS
  BEGIN
    ut.expect(raise_salary(1000, 3.333)).to_equal(1033.34);
  END;

  PROCEDURE employee_count IS
    l_count NUMBER;
  BEGIN
    INSERT INTO employees (employee_id, first_name, last_name) VALUES (999, 'Grace', 'Hopper');
    SELECT COUNT(*) INTO l_count FROM employees WHERE employee_id = 999;
    ut.expect(l_count, 'the new employee is counted').to_equal(1);
  END;

  PROCEDURE broken IS
    l_salary NUMBER;
  BEGIN
    SELECT salary INTO l_salary FROM employees WHERE employee_id = -42;
  END;

  PROCEDURE later IS
  BEGIN
    NULL;
  END;

  PROCEDURE lowers IS
  BEGIN
    ut.expect(raise_salary(1000, -10)).to_be_less_than(1000);
  END;
END test_salary;
/`;

export const REALTIME_SAMPLE = `<?xml version="1.0"?>
<event type="pre-run">
  <items>
    <suite id="hr">
      <name>hr</name>
      <items>
        <suite id="hr.payroll">
          <name>payroll</name>
          <items>
            <suite id="hr.payroll.test_salary">
              <name>test_salary</name>
              <description>Salary rules</description>
              <items>
                <test id="hr.payroll.test_salary.raise_ten">
                  <executableType>test</executableType>
                  <ownerName>HR</ownerName>
                  <objectName>test_salary</objectName>
                  <procedureName>raise_ten</procedureName>
                  <disabled>false</disabled>
                  <name>raise_ten</name>
                  <description>Raise of 10 percent</description>
                  <testNumber>1</testNumber>
                </test>
                <test id="hr.payroll.test_salary.raise_rounds">
                  <executableType>test</executableType>
                  <ownerName>HR</ownerName>
                  <objectName>test_salary</objectName>
                  <procedureName>raise_rounds</procedureName>
                  <disabled>false</disabled>
                  <name>raise_rounds</name>
                  <description>Raise rounds to cents</description>
                  <testNumber>2</testNumber>
                </test>
                <test id="hr.payroll.test_salary.employee_count">
                  <executableType>test</executableType>
                  <ownerName>HR</ownerName>
                  <objectName>test_salary</objectName>
                  <procedureName>employee_count</procedureName>
                  <disabled>false</disabled>
                  <name>employee_count</name>
                  <description>Count of employees</description>
                  <testNumber>3</testNumber>
                </test>
                <test id="hr.payroll.test_salary.broken">
                  <executableType>test</executableType>
                  <ownerName>HR</ownerName>
                  <objectName>test_salary</objectName>
                  <procedureName>broken</procedureName>
                  <disabled>false</disabled>
                  <name>broken</name>
                  <description>Broken test raises an error</description>
                  <testNumber>4</testNumber>
                </test>
                <test id="hr.payroll.test_salary.later">
                  <executableType>test</executableType>
                  <ownerName>HR</ownerName>
                  <objectName>test_salary</objectName>
                  <procedureName>later</procedureName>
                  <disabled>true</disabled>
                  <disabledReason>Waiting for the new grid</disabledReason>
                  <name>later</name>
                  <description>Not ready yet</description>
                  <testNumber>5</testNumber>
                </test>
                <suite id="hr.payroll.test_salary.negative">
                  <name>negative</name>
                  <description>negative raises</description>
                  <items>
                    <test id="hr.payroll.test_salary.negative.lowers">
                      <executableType>test</executableType>
                      <ownerName>HR</ownerName>
                      <objectName>test_salary</objectName>
                      <procedureName>lowers</procedureName>
                      <disabled>false</disabled>
                      <name>lowers</name>
                      <description>A negative raise lowers the salary</description>
                      <testNumber>6</testNumber>
                    </test>
                  </items>
                </suite>
              </items>
            </suite>
          </items>
        </suite>
      </items>
    </suite>
  </items>
  <totalNumberOfTests>6</totalNumberOfTests>
</event>
<?xml version="1.0"?>
<event type="pre-suite">
  <suite id="hr">
  </suite>
</event>
<?xml version="1.0"?>
<event type="pre-suite">
  <suite id="hr.payroll">
  </suite>
</event>
<?xml version="1.0"?>
<event type="pre-suite">
  <suite id="hr.payroll.test_salary">
  </suite>
</event>
<?xml version="1.0"?>
<event type="pre-test">
  <test id="hr.payroll.test_salary.raise_ten">
    <testNumber>1</testNumber>
    <totalNumberOfTests>6</totalNumberOfTests>
  </test>
</event>
<?xml version="1.0"?>
<event type="post-test">
  <test id="hr.payroll.test_salary.raise_ten">
    <testNumber>1</testNumber>
    <totalNumberOfTests>6</totalNumberOfTests>
    <startTime>2026-11-02T10:57:03.814997</startTime>
    <endTime>2026-11-02T10:57:03.851940</endTime>
    <executionTime>.036943</executionTime>
    <counter>
      <disabled>0</disabled>
      <success>1</success>
      <failure>0</failure>
      <error>0</error>
      <warning>0</warning>
    </counter>
  </test>
</event>
<?xml version="1.0"?>
<event type="pre-test">
  <test id="hr.payroll.test_salary.raise_rounds">
    <testNumber>2</testNumber>
    <totalNumberOfTests>6</totalNumberOfTests>
  </test>
</event>
<?xml version="1.0"?>
<event type="post-test">
  <test id="hr.payroll.test_salary.raise_rounds">
    <testNumber>2</testNumber>
    <totalNumberOfTests>6</totalNumberOfTests>
    <startTime>2026-11-02T10:57:03.853372</startTime>
    <endTime>2026-11-02T10:57:03.953871</endTime>
    <executionTime>.100499</executionTime>
    <counter>
      <disabled>0</disabled>
      <success>0</success>
      <failure>1</failure>
      <error>0</error>
      <warning>0</warning>
    </counter>
    <failedExpectations>
      <expectation>
        <message><![CDATA[Actual: 1033.33 (number) was expected to equal: 1033.34 (number)]]></message>
        <caller><![CDATA[at "HR.TEST_SALARY.RAISE_ROUNDS", line 8 ut.expect(raise_salary(1000, 3.333)).to_equal(1033.34);]]></caller>
      </expectation>
    </failedExpectations>
  </test>
</event>
<?xml version="1.0"?>
<event type="pre-test">
  <test id="hr.payroll.test_salary.employee_count">
    <testNumber>3</testNumber>
    <totalNumberOfTests>6</totalNumberOfTests>
  </test>
</event>
<?xml version="1.0"?>
<event type="post-test">
  <test id="hr.payroll.test_salary.employee_count">
    <testNumber>3</testNumber>
    <totalNumberOfTests>6</totalNumberOfTests>
    <startTime>2026-11-02T10:57:03.955545</startTime>
    <endTime>2026-11-02T10:57:03.963887</endTime>
    <executionTime>.008342</executionTime>
    <counter>
      <disabled>0</disabled>
      <success>1</success>
      <failure>0</failure>
      <error>0</error>
      <warning>0</warning>
    </counter>
  </test>
</event>
<?xml version="1.0"?>
<event type="pre-test">
  <test id="hr.payroll.test_salary.broken">
    <testNumber>4</testNumber>
    <totalNumberOfTests>6</totalNumberOfTests>
  </test>
</event>
<?xml version="1.0"?>
<event type="post-test">
  <test id="hr.payroll.test_salary.broken">
    <testNumber>4</testNumber>
    <totalNumberOfTests>6</totalNumberOfTests>
    <startTime>2026-11-02T10:57:03.965126</startTime>
    <endTime>2026-11-02T10:57:03.969768</endTime>
    <executionTime>.004642</executionTime>
    <counter>
      <disabled>0</disabled>
      <success>0</success>
      <failure>0</failure>
      <error>1</error>
      <warning>0</warning>
    </counter>
    <errorStack><![CDATA[ORA-01403: no data found
ORA-06512: at "HR.TEST_SALARY", line 21
ORA-06512: at "HR.TEST_SALARY", line 21
ORA-06512: at line 7]]></errorStack>
  </test>
</event>
<?xml version="1.0"?>
<event type="pre-test">
  <test id="hr.payroll.test_salary.later">
    <testNumber>5</testNumber>
    <totalNumberOfTests>6</totalNumberOfTests>
  </test>
</event>
<?xml version="1.0"?>
<event type="post-test">
  <test id="hr.payroll.test_salary.later">
    <testNumber>5</testNumber>
    <totalNumberOfTests>6</totalNumberOfTests>
    <startTime>2026-11-02T10:57:03.971492</startTime>
    <endTime>2026-11-02T10:57:03.971492</endTime>
    <executionTime>0</executionTime>
    <counter>
      <disabled>1</disabled>
      <success>0</success>
      <failure>0</failure>
      <error>0</error>
      <warning>0</warning>
    </counter>
  </test>
</event>
<?xml version="1.0"?>
<event type="pre-suite">
  <suite id="hr.payroll.test_salary.negative">
  </suite>
</event>
<?xml version="1.0"?>
<event type="pre-test">
  <test id="hr.payroll.test_salary.negative.lowers">
    <testNumber>6</testNumber>
    <totalNumberOfTests>6</totalNumberOfTests>
  </test>
</event>
<?xml version="1.0"?>
<event type="post-test">
  <test id="hr.payroll.test_salary.negative.lowers">
    <testNumber>6</testNumber>
    <totalNumberOfTests>6</totalNumberOfTests>
    <startTime>2026-11-02T10:57:03.973160</startTime>
    <endTime>2026-11-02T10:57:03.978923</endTime>
    <executionTime>.005763</executionTime>
    <counter>
      <disabled>0</disabled>
      <success>1</success>
      <failure>0</failure>
      <error>0</error>
      <warning>0</warning>
    </counter>
  </test>
</event>
<?xml version="1.0"?>
<event type="post-suite">
  <suite id="hr.payroll.test_salary.negative">
    <startTime>2026-11-02T10:57:03.972589</startTime>
    <endTime>2026-11-02T10:57:03.980236</endTime>
    <executionTime>.007647</executionTime>
    <counter>
      <disabled>0</disabled>
      <success>1</success>
      <failure>0</failure>
      <error>0</error>
      <warning>0</warning>
    </counter>
  </suite>
</event>
<?xml version="1.0"?>
<event type="post-suite">
  <suite id="hr.payroll.test_salary">
    <startTime>2026-11-02T10:57:03.812722</startTime>
    <endTime>2026-11-02T10:57:03.981385</endTime>
    <executionTime>.168663</executionTime>
    <counter>
      <disabled>1</disabled>
      <success>3</success>
      <failure>1</failure>
      <error>1</error>
      <warning>0</warning>
    </counter>
  </suite>
</event>
<?xml version="1.0"?>
<event type="post-suite">
  <suite id="hr.payroll">
    <startTime>2026-11-02T10:57:03.812230</startTime>
    <endTime>2026-11-02T10:57:03.982495</endTime>
    <executionTime>.170265</executionTime>
    <counter>
      <disabled>1</disabled>
      <success>3</success>
      <failure>1</failure>
      <error>1</error>
      <warning>0</warning>
    </counter>
  </suite>
</event>
<?xml version="1.0"?>
<event type="post-suite">
  <suite id="hr">
    <startTime>2026-11-02T10:57:03.811337</startTime>
    <endTime>2026-11-02T10:57:03.983759</endTime>
    <executionTime>.172422</executionTime>
    <counter>
      <disabled>1</disabled>
      <success>3</success>
      <failure>1</failure>
      <error>1</error>
      <warning>0</warning>
    </counter>
  </suite>
</event>
<?xml version="1.0"?>
<event type="post-run">
  <run>
    <startTime>2026-11-02T10:57:03.809040</startTime>
    <endTime>2026-11-02T10:57:03.984915</endTime>
    <executionTime>.175875</executionTime>
    <counter>
      <disabled>1</disabled>
      <success>3</success>
      <failure>1</failure>
      <error>1</error>
      <warning>0</warning>
    </counter>
  </run>
</event>
`;
