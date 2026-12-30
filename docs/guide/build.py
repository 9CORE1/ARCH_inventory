"""참가자 가이드 원고. 실행하면 guide.html을 만든다. PDF는 build.mjs가 만든다."""
import re
from pathlib import Path

NAME = 'AI 도면 사전분석 관리 시스템'
BLUE, FIX, LAB = 'b', 'o', 't'  # 기능 추가, 리뷰 반영, 실험·구조

def steps(rows, start=1):
    return '<ol class="steps">' + ''.join(f'<li><i class="{c}">{n}</i><p><b>{t}</b> · {d}</p></li>' for n, (c, t, d) in enumerate(rows, start)) + '</ol>'
def table(head, rows, widths, cls=''):
    cols = ''.join(f'<col style="width:{w}%">' for w in widths)
    return f'<table class="{cls}"><colgroup>{cols}</colgroup><thead><tr>' + ''.join(f'<th>{h}</th>' for h in head) + '</tr></thead><tbody>' + ''.join('<tr>' + ''.join(f'<td>{c}</td>' for c in r) + '</tr>' for r in rows) + '</tbody></table>'
def box(cls, title, body): return f'<div class="box {cls}"><h3>{title}</h3>{body}</div>'
def ul(items): return '<ul>' + ''.join(f'<li>{i}</li>' for i in items) + '</ul>'
def checks(title, items): return box('green', title, '<ul class="check">' + ''.join(f'<li>{i}</li>' for i in items) + '</ul>')
def asks(rows): return '<div class="group"><h2>따라 하는 요청문</h2>' + ''.join(f'<div class="ask"><b>{k}</b>{t}</div>' for k, t in rows) + '</div>'
# 배포한 앱의 QR코드. 주소가 바뀌면 qr.swift로 다시 만든다.
APP_URL = 'https://9core1.github.io/ARCH_inventory/'
QR = f'<a class="qr" href="{APP_URL}"><img src="img/qr.svg" alt="앱 열기 QR코드"></a>'
def shot(name, height, caption, top=0, zoom=100, cls=''): return f'<figure><div class="shot {cls}" style="height:{height}pt"><img src="img/{name}.png" style="margin-top:-{top}pt;width:{zoom}%"></div><figcaption>{caption}</figcaption></figure>'
def two(a, b, cls=''): return f'<div class="two {cls}"><div>{a}</div><div>{b}</div></div>'
def page(tag, title, side, body): return f'<header class="top"><span class="tag">{tag}</span><h1>{title}</h1><span class="side">{side}</span>{QR}</header>{body}'

cover = f'''<header class="cover"><div><p class="kicker">AI로 {NAME.replace("AI ", "")} 만들기 · 참가자 가이드</p><h1>실제 개발 순서 따라 하기</h1>
<p>도면을 전문 판별 솔루션에 넣기 전에 AI로 미리 분석하는 시스템을 Step 1~12 순서대로 정리했습니다. <b>3D 미리보기</b>와 <b>실측 기록</b>, 사용 순서까지 담았습니다.</p></div>
<div class="fields"><p>소속</p><p>이름</p><p>시작한 날</p></div>{QR}</header>''' + two(
    box('blue', '활용 방법', '<ol><li>아래 표에서 <b>만들려는 기능과 비슷한 Step</b>을 찾습니다.</li><li>그 Step 쪽의 <b>진행 순서</b>를 보고 같은 순서로 요청합니다.</li><li>요청문의 <b>[ ]</b> 안은 우리 회사 업무로 바꿔 씁니다.</li><li>주황색 <b>「미리 넣을 문장」</b>은 처음 요청에 함께 넣습니다.</li><li>요청문에 실제 회사 이름·고객 정보·도면 내용은 쓰지 않습니다.</li></ol>'),
    box('', '쪽마다 표시', '<p class="key"><i class="b"></i>기능 추가</p><p class="key"><i class="o"></i>수정·리뷰 반영</p><p class="key"><i class="t"></i>실험·구조 결정</p><p class="dim">요청문 번호는 「Step-순서」입니다(예: 4-2 = Step 4의 두 번째 요청). 실제 진행 내용을 다듬었습니다.</p>'), 'wide') + '''
<div class="sec"><span class="tag blue">전체 일정</span><h1>Step 1~12 개발 내용</h1><span class="side">중대 지적 = 코드 리뷰의 CRITICAL·HIGH 건수</span></div>''' + table(
    ['단계', '주제', '만든 것', '중대 지적', '쪽'], [
    ['<b>Step 1</b>', '<b>계획 · AI 실험</b>', '목표 정하기, 가상 도면 32장, 문자 인식과 형상 AI 비교', '-', '2'],
    ['<b>Step 2</b>', '<b>파일 점검</b>', '여러 장 등록, 해상도·회전·잘림 점검, 등급과 대시보드', '6', '2'],
    ['<b>Step 3</b>', '<b>판독 · 값 확인</b>', 'AI가 도번·재질·치수·구멍을 읽고 사람이 도면 위에서 확정', '10', '2'],
    ['<b>Step 4</b>', '<b>유사 후보</b>', '값이 겹치는 도면 찾기, 두 도면 비교, 중요 차이 표시', '6', '3'],
    ['<b>Step 5</b>', '<b>전달 자료</b>', '보고서·CSV·JSON·원본을 ZIP 하나로 내보내기', '2', '3'],
    ['<b>Step 6</b>', '<b>예지보전 연계</b>', '설비·센서·부품 등록, 이상 알림에서 도면으로 이동', '8', '4'],
    ['<b>Step 7</b>', '<b>항목 분석</b>', '추출·계산·추정할 항목 고르기, 치수 역할, 중량 추정', '5', '4'],
    ['<b>Step 8</b>', '<b>동일품 판정</b>', '사람의 판정과 이력, 부품 묶음, 모순된 판정 검사', '5', '5'],
    ['<b>Step 9</b>', '<b>판정 활용</b>', '확정된 부품과 비교, 의심되는 값 표시, 표기 규칙', '2', '5'],
    ['<b>Step 10</b>', '<b>분류 정리</b>', '물품 분류 제안과 확정, 재질·크기별 목록, CSV', '3', '6'],
    ['<b>Step 11</b>', '<b>3D 미리보기</b>', '확정한 치수로 플랜지·링·축·판재의 대략적인 모양 그리기', '2', '7'],
    ['<b>Step 12</b>', '<b>실측 · 정기 점검</b>', '잰 값을 도면 공차와 비교, 점검·교체 일정과 기록', '3', '8'],
    ['<b>활용</b>', '<b>사용 순서</b>', '완성된 시스템을 업무에 쓰는 일곱 가지 상황과 남은 과제', '-', '8']], [9, 17, 54, 13, 7], 'plan') + '<div class="three">' + box('', '합계', '<p>단계별 코드 리뷰 11회, 중대 지적 52건 반영<br>자동 검사 880개(단위 828 · 화면 52)</p>') + box('', '개발 환경', '<p>Claude Code, Node.js, TypeScript·React, PP-OCRv5(문자 인식), three.js(3D), Vitest·Playwright</p>') + box('', '도면을 외부로 보내지 않음', '<p>판독과 저장을 모두 브라우저 안에서 처리하고, 외부 연결을 차단</p>') + '''</div>
<div class="sec"><span class="tag teal">공통</span><h1>Step마다 반복한 기본 흐름</h1><span class="side">Step 2~12를 이 순서로 진행</span></div>
<div class="flow"><div><b>① 계획</b>범위와 완료 조건 정하기</div><span>→</span><div><b>② 구현</b>자동 검사와 함께 기능 만들기</div><span>→</span><div><b>③ 검증</b>자동 검사와 화면 확인</div><span>→</span><div><b>④ 코드 리뷰</b>심각도별로 받고, 재현한 뒤 수정</div><span>→</span><div><b>⑤ 정리</b>다시 검사하고 문서 갱신</div></div>''' + two(
    '<div class="ask"><b>시작할 때</b>PLAN.md와 README를 읽고, 지난번 진행 상황과 이번에 할 일을 3줄로 정리해 줘. 아직 고치지 마.</div>',
    '<div class="ask"><b>마칠 때</b>한 일과 남은 일을 README와 PLAN.md에 정리하고, 자동 검사를 모두 돌린 결과를 알려 줘.</div>') + two(
    box('blue', '처음 계획과 달라진 점', '<p>처음에는 <b>Step 6까지</b> 계획했습니다. 써 본 뒤 나온 요구로 항목 분석부터 실측 비교까지(<b>Step 7~12</b>) 더했습니다.</p>'),
    box('', '숫자를 읽을 때', '<p>이 가이드의 정확도는 모두 <b>직접 만든 가상 도면</b>으로 잰 값입니다. 실제 도면의 성능으로 인용하지 않습니다.</p>'))

p2 = page('Step 1~3', '계획 · 파일 점검 · 값 확인', '작게 실험하고, AI가 읽으면 사람이 확정', two('<h2>Step 1 계획과 AI 실험</h2>' + steps([
    (LAB, '목표 좁히기', '「전문 솔루션에 넣기 전 사전 분석」으로 범위를 정함'),
    (BLUE, '가상 도면 32장', '두 회사 양식으로 그리고, 구멍·나사만 다른 가짜 부품을 섞음'),
    (LAB, 'AI 시험', '문자 인식은 쓰고, 결과가 나쁜 형상 AI는 제외'),
    (LAB, '방식 결정', '서버 없이 브라우저 안에서 AI를 실행')]),
    '<h2>Step 2~3 파일 점검과 값 확인</h2>' + steps([
    (BLUE, '등록과 점검', '해상도·흐림·회전·잘림·암호를 검사해 등급으로 나눔'),
    (BLUE, 'AI 판독', '글자가 있는 PDF는 직접 추출, 스캔은 문자 인식'),
    (BLUE, '값 확인', '도면의 자리를 강조하고, 사람이 고치거나 확정'),
    (FIX, '리뷰 반영', '확인 없이 넘어가는 값, 사라지는 확정값')])) + two(
    '<h2>실험 결과 (검증용 도면 12장)</h2>' + table(['시험', '깨끗함', '스캔'], [
    ['치수·구멍·나사를 정확히 읽음', '82 / 84', '68 / 84'],
    ['도번이 다른 같은 부품을 1순위로 찾음', '8 / 8', '8 / 8'],
    ['형상 AI만으로 1순위로 찾음', '3 / 8', '4 / 8']], [62, 19, 19]) + '<p class="dim">Ø를 0으로 읽거나(Ø120 → 0120) 짧은 숫자를 놓치는 일이 잦아, 치수·구멍·재질은 항상 사람이 확정하게 했습니다.</p>',
    shot('reading', 142, '값 확인 화면. 고른 값의 자리와 확대 그림을 함께 보여 줍니다.')) + asks([
    ('1-1 계획 · Plan', '[전문 도면 판별 솔루션]을 쓰기 전에 AI로 도면을 사전 분석하는 시스템을 만들려고 해. 참고자료를 검토해서 답할 질문과 답하지 않을 질문, 화면 목록, 단계별 완료 조건을 표로 제안해 줘. 아직 만들지 마.'),
    ('1-2 실험', '정답표가 있는 시험용 [도면]을 만들고 문자 인식 방법을 두 가지 이상 비교해 줘. 구멍이나 나사만 다른 가짜 부품도 섞고, 쓰지 않을 방법과 이유도 적어.'),
    ('2-1 점검', '[도면]을 여러 장 올리면 해상도, 흐림, 회전, 잘림, 암호를 점검해 [통과 / 보완 필요 / 원본 재요청 / 중복]으로 나눠 줘. 파일은 브라우저에만 저장하고 외부 연결은 모두 막아.'),
    ('3-1 판독', '점검을 통과한 [도면]에서 [도번·재질·단위·치수·구멍·나사]를 읽고, 도면 위에서 하나씩 확인하게 해 줘. 읽지 못한 글자도 보여 주고, 모두 처리하기 전에는 다음 단계로 넘기지 마.')]) +
    '<h2>리뷰에서 찾은 문제 (CRITICAL·HIGH 16건 중 일부)</h2>' + table(['문제', '수정'], [
    ['백업 복원에 실패하면 기존 도면까지 지워질 수 있음', '새 자료를 모두 확인한 뒤 한 번에 바꿈'],
    ['AI가 찾고도 읽지 못한 글자가 조용히 버려짐', '「읽지 못한 글자」로 남겨 확인하게 함'],
    ['판독 중에 확정한 값을 AI 결과가 덮어씀', '저장 직전에 최신 상태를 다시 확인']], [54, 46]) + two(
    checks('Step 1~3 확인 항목', ['정답을 아는 시험 도면이 있다', '문제 있는 도면이 이유와 함께 나뉜다', '값을 모두 처리해야 「판별 의뢰 가능」이 된다', '외부로 나가는 연결이 없다']),
    box('orange', '미리 넣을 문장 → 3-1', '<p><b>「AI의 신뢰도가 높아도 자동으로 확정하지 마. 찾았지만 읽지 못한 것을 따로 알려 주고, 사람이 확정한 값은 어떤 경우에도 덮어쓰지 마.」</b></p>')))

p4 = page('Step 4~5', '유사 후보와 전달 자료', '점수 대신 근거를 보여 줌', two('<h2>실제 진행 순서</h2>' + steps([
    (BLUE, '표기 풀이', '6-Ø14와 6xØ14처럼 적는 방법만 다른 값을 같게 읽음'),
    (BLUE, '후보 찾기', '읽은 값이 겹치는 도면을 찾고, 중요 차이가 있는 도면도 숨기지 않고 따로 묶음'),
    (BLUE, '두 도면 비교', '차이를 누르면 양쪽 도면의 자리를 강조'),
    (FIX, 'Step 4 리뷰 반영', '깊이 10.5와 10의 차이를 낮춰 보던 문제 등'),
    (BLUE, '전달 자료', '확인을 마친 도면만 보고서·CSV·JSON·원본으로 묶어 ZIP으로 저장'),
    (FIX, 'Step 5 리뷰 반영', 'M8x25의 길이 25가 피치로 나가던 문제 등')]),
    shot('compare', 196, '두 도면 비교. 모양은 같지만 구멍이 6-Ø14와 6-Ø12로 다릅니다.') + checks('Step 4~5 확인 항목', ['짝이 되는 도면이 후보 위쪽에 나온다', '구멍만 다른 도면을 중요 차이로 알린다', '값 확인이 덜 된 도면은 내보낼 수 없다'])) + asks([
    ('4-1 후보', '확정한 값이 겹치는 [도면]을 찾아 줘. 종합 점수는 만들지 말고 「같은 값 7/8개」처럼 근거를 보여 줘. [구멍·나사·재질·단위]가 다르면 중요 차이로 알려.'),
    ('4-2 비교', '두 [도면]을 나란히 놓고 차이를 표로 보여 줘. 줄을 누르면 양쪽에서 해당 자리를 강조해. 확실하지 않은 차이는 「확인 필요」로 구분해.'),
    ('5-1 전달', '확인을 마친 [도면]과 고른 비교 대상을 ZIP 하나로 내보내 줘. 사람이 읽는 보고서, 엑셀용 CSV, 프로그램용 JSON, 원본을 담고, 확인하지 않은 값은 그렇다고 표시해.')]) +
    '<h2>리뷰에서 찾은 문제 (HIGH 8건 중 일부)</h2>' + table(['문제', '수정'], [
    ['DP10.5와 DP10의 차이를 「확인 필요」로 낮춤', '숫자를 통째로 읽고, 모르는 기호는 버리지 않음'],
    ['사람이 고른 도면이 값이 바뀌면 목록에서 사라짐', '고른 도면은 항상 남기고 다시 확인하라고 알림'],
    ['읽지 못한 값이 있는데 「한쪽에만 있음」으로 단정', '양쪽 확인이 끝났을 때만 없다고 표시'],
    ['1/2이 1로, 길이가 피치로 바뀌어 전달됨', '표기 전체를 해석했을 때만 숫자를 채움'],
    ['확인하지 않은 값이 확정된 값처럼 전달됨', '보고서와 자료에 「확인 안 함」 표시']], [54, 46]) + two(
    box('sky', 'ZIP에 담기는 것', '<p><b>보고서.html</b> 사람이 읽는 보고서<br><b>값목록.csv</b> 엑셀에서 여는 목록<br><b>handoff.json</b> 프로그램이 읽는 자료<br><b>drawings/</b> 도면 원본</p>'),
    box('orange', '미리 넣을 문장 → 4-1, 5-1', '<p>비교에서 가장 위험한 것은 다른 값을 같다고 하는 일입니다. <b>「해석하지 못한 표기는 버리지 말고 원문 그대로 보여 주고, 확실하지 않으면 같다고도 다르다고도 하지 마.」</b></p>')))

p5 = page('Step 6~7', '예지보전 연계 · 항목 분석', '모르면 숫자와 판단을 내지 않음', two('<h2>Step 6 예지보전 연계</h2>' + steps([
    (BLUE, '설비 등록', '설비 → 센서 → 부품을 등록하고 도면을 연결'),
    (BLUE, '이상 판단', '센서 CSV를 넣어 기준을 이어서 넘으면 알림'),
    (BLUE, '도면으로 이동', '의심 부품의 도면을 열고 점검 항목 제안'),
    (FIX, '리뷰 반영', '지적 22건. 놓치는 이상과 사라지는 알림')]) + shot('maintenance', 131, '주의 기준을 넘은 가상 펌프. 의심 부품에서 도면을 엽니다.'),
    '<h2>Step 7 항목 분석</h2>' + steps([
    (BLUE, '종류와 항목', '부품 종류를 제안하고, 분석할 항목을 골라 저장'),
    (BLUE, '치수 역할', '외경·내경·길이를 제안하고 사람이 적용'),
    (BLUE, '계산과 추정', '한계 치수는 계산, 중량·소재 크기는 추정'),
    (FIX, '리뷰 반영', '지적 22건. 경고 없이 틀린 숫자가 나오는 문제')]) + shot('analysis-2', 131, '중량 추정. 가정한 내용을 함께 표시합니다.', 0, 56, 'inset')) +
    '<h2>추출 · 계산 · 추정을 다르게 다룸</h2>' + table(['구분', '예', '믿을 수 있는 정도'], [
    ['<b>추출</b>', '재질 S45C, 구멍 6-Ø14', '도면에 적힌 값. 사람이 확정'],
    ['<b>계산</b>', 'Ø40 H7 → 40~40.025 mm, PCD 95의 6구멍 → 간격 47.5 mm', '규격표나 공식으로 정해짐'],
    ['<b>추정</b>', '중량 약 2.35 kg, 소재 Ø125 × 85 mm', '모양을 가정한 값. 가정을 함께 표시']], [12, 53, 35]) + '<p class="dim">가상 도면 42장으로 잰 결과: 부품 종류 42/42, 부피 31/31 맞음. 치수 역할은 226개 중 218개 맞고 틀린 제안 0개.</p>' + asks([
    ('6-1 설비 · Plan', '[설비 → 센서 → 부품]을 등록하고 부품에 [도면]을 연결하려고 해. 고장을 예측할 이력이 없으니 할 수 있는 것과 할 수 없는 것을 먼저 나눠 줘. 아직 만들지 마.'),
    ('6-2 알림', '측정값이 기준을 [3번 연속] 넘으면 이유와 함께 알리고, 의심 부품의 [도면]으로 바로 가게 해 줘. 고장 원인이라고 단정하지 마.'),
    ('7-1 항목', '부품 종류마다 분석할 항목을 고르게 해 줘. 치수가 [외경·내경·길이] 중 무엇인지 제안하고, 사람이 적용해야 쓰게 해.'),
    ('7-2 계산', '확정한 값만으로 [한계 치수·구멍 간격·중량]을 구해 줘. 값이 모자라거나 맞지 않으면 숫자 대신 무엇이 필요한지 알려 줘.')]) +
    '<h2>리뷰에서 찾은 문제 (HIGH 13건 중 일부)</h2>' + table(['문제', '수정'], [
    ['60번 중 40번이 경고 기준을 넘어도 「기준 이내」', '최근 10번 중 5번 이상 넘어도 알림'],
    ['기준을 바꾸면 알림이 처리 기록 없이 사라짐', '사람이 처리할 때까지 남김'],
    ['내경이 바깥지름보다 커도 중량을 계산함', '치수끼리 맞는지 먼저 검사']], [54, 46]) + two(
    checks('Step 6~7 확인 항목', ['사람이 처리할 때까지 알림이 남는다', '알림에서 의심 부품의 도면이 열린다', '값이 모자라면 숫자 대신 필요한 값을 알려 준다']),
    box('orange', '미리 넣을 문장 → 6-2, 7-2', '<p><b>「알려야 하는데 알리지 않는 경우와, 틀린 숫자가 경고 없이 나오는 경우를 먼저 적고 자동 검사를 만들어 줘.」</b></p>')))

p7 = page('Step 8~9', '동일품 판정과 활용', 'AI는 근거까지, 확정은 사람이', two('<h2>Step 8 동일품 판정</h2>' + steps([
    (LAB, '원칙 결정', '사람이 확정하고, 중요 차이가 있으면 막음'),
    (BLUE, '판정과 묶음', '이유와 함께 저장하고, 동일품을 한 부품으로 모음'),
    (BLUE, '모순 검사', 'A=B, B=C인데 A와 C가 다르면 묶지 않음'),
    (FIX, '리뷰 반영', '지적 19건. 유지되면 안 되는 판정이 남던 문제')]) + shot('verdict', 136, '판정 화면. 형상을 직접 비교했다고 체크해야 확정됩니다.', 6, 150),
    '<h2>Step 9 판정 활용</h2>' + steps([
    (BLUE, '의심되는 값', '새 도면을 묶음과 비교해 하나만 다르면 알림'),
    (BLUE, '표기 규칙', '적는 방법만 다른 값을 제안하고 사람이 승인'),
    (LAB, '효과 측정', '일부러 오류를 넣은 도면으로 확인'),
    (FIX, '리뷰 반영', '규칙이 너무 넓게 적용되던 문제')]) + shot('suspect', 136, '의심되는 값. 자동으로 고치지 않고 확인할 자리를 알립니다.')) + asks([
    ('8-1 원칙 · Plan', '비슷한 [도면]이 같은 부품인지 판정하는 기능을 만들려고 해. 누가 확정할지, 언제 막을지, 잘못 판정하면 어떻게 되돌릴지 선택지를 제안해 줘. 아직 만들지 마.'),
    ('8-2 판정', '사람이 [동일품 / 비동일품 / 추가 검토]로 판정하고 이유를 남기게 해 줘. 중요 차이가 있으면 막고, 동일품끼리 묶을 때 직접 비교하지 않은 쌍도 검사해.'),
    ('9-1 활용', '새 [도면]을 확정된 부품 묶음과 비교해 줘. 자동으로 묶거나 값을 고치지 말고, 하나만 다른 값이 있으면 잘못 읽은 것인지 확인하게 알려 줘.'),
    ('9-2 측정', '이 기능이 효과가 있는지 측정해 줘. 어떤 조건에서 잰 값인지, 이 자료로 잴 수 없는 것은 무엇인지도 적어.')]) +
    '<h2>리뷰에서 찾은 문제 (HIGH 7건 중 일부)</h2>' + table(['문제', '수정'], [
    ['주석·개정이 바뀌어도 판정이 그대로 유지됨', '사람이 판정할 때 본 값을 모두 기억해 비교'],
    ['다른 탭에서 한 판정을 모르고 덮어씀', '화면에서 본 이력과 다르면 저장하지 않음'],
    ['표기 규칙이 뜻이 다른 값에까지 적용됨', '숫자·깊이가 다르면 등록하지 못하게 막음']], [54, 46]) +
    '<h2>가상 도면으로 잰 효과</h2>' + table(['확인', '결과', '읽을 때 주의할 점'], [
    ['한 글자 오류 1개를 넣은 도면', '169건 중 164건을 자리까지 맞게 알림', '묶음의 도면을 복사한 가장 유리한 조건'],
    ['잘못 의심하는 비율', '재지 못함', '실제 도면이 있어야 잴 수 있음']], [29, 36, 35]) + two(
    checks('Step 8~9 확인 항목', ['구멍이 다른 도면은 동일품으로 확정되지 않는다', '값을 고치면 「다시 확인할 판정」으로 옮겨진다', '새 도면이 자동으로 묶이지 않는다']),
    box('orange', '미리 넣을 문장 → 8-2, 9-2', '<p><b>「판정한 뒤 값이 바뀌는 경우와 두 화면에서 동시에 판정하는 경우를 자동 검사로 확인해 줘. 이 시험이 실패할 수 있는 조건인지도 먼저 확인해.」</b></p>')))

p9 = page('Step 10', '분류 정리', '제안은 근거와 함께, 분류는 사람이', two('<h2>실제 진행 순서</h2>' + steps([
    (LAB, '되는지 검토', '무료로 되는지, 무엇을 근거로 나눌 수 있는지 먼저 확인'),
    (BLUE, '분류 목록', '플랜지·축·브래킷 등 13개로 시작해 회사 이름으로 고치기'),
    (BLUE, '근거 있는 제안', '동일품의 분류 → 같은 품명의 기록 → 품명의 끝말 순서로 봄'),
    (BLUE, '한꺼번에 확정', '맞는 제안만 체크해 여러 장을 한 번에 확정'),
    (BLUE, '정리 목록', '분류별·재질별·크기별로 묶고 검색, CSV로 저장'),
    (FIX, '리뷰 반영', '지적 18건. 보지 않은 분류의 저장, 재질·크기 오류')]),
    shot('pending', 128, '확인할 분류. 제안한 근거를 보고 맞는 것만 체크합니다.') + checks('Step 10 확인 항목', ['처음부터 체크된 도면이 없다', '모르는 품명은 「분류 필요」로 남는다', '분류한 뒤 품명이 바뀌면 다시 확인하라고 알린다'])) +
    shot('catalog', 156, '정리 목록. 확정한 분류별로 도번·품명·재질·가장 큰 치수를 모아 봅니다.', 141) + asks([
    ('10-1 검토 · Plan', '[도면]의 물품을 분류해 정리하고 싶어. 무료로 가능한지, 무엇을 근거로 나눌지, 틀리기 쉬운 경우는 무엇인지 검토해 줘. 아직 만들지 마.'),
    ('10-2 분류', '[품명]과 앞서 사람이 정한 기록으로 분류를 제안하고 근거를 보여 줘. 근거가 없거나 서로 다르면 제안하지 말고, 사람이 체크한 것만 저장해.'),
    ('10-3 정리', '확정한 분류와 [재질·크기]로 묶어 보고 검색하게 해 줘. CSV로 내려받을 때 사람이 확정한 분류와 제안을 구분해.')]) +
    '<h2>리뷰에서 찾은 문제 (HIGH 3건과 그 밖의 예)</h2>' + table(['문제', '수정'], [
    ['체크한 뒤 제안이 바뀌면 보지 않은 분류가 저장됨', '체크할 때 본 내용과 다르면 체크를 풀고 알림'],
    ['공구강 STS3을 스테인리스로 나눔', '숫자 자릿수까지 보고 구분. 중량 계산도 함께 수정'],
    ['치수 1,200을 1 mm로 읽어 크기를 잘못 나눔', '풀지 못한 치수가 있으면 「치수 확인 필요」'],
    ["SHAFT SEAL을 축으로 제안함", '끝말을 모르면 제안하지 않음']], [54, 46]) +
    box('orange', '미리 넣을 문장 → 10-2', '<p><b>「사람이 화면에서 본 것과 저장되는 것이 다르면 저장하지 말고 알려 줘. 제안이 바뀌는 경우와 다른 탭에서 먼저 저장한 경우를 자동 검사로 확인해.」</b></p>'))

def trio(items): return '<div class="trio">' + ''.join(shot(n, h, c, t) for n, h, c, t in items) + '</div>'
p10 = page('Step 11', '3D 미리보기', '확정한 치수로 그리는 대략적인 모양', two('<h2>실제 진행 순서</h2>' + steps([
    (LAB, '범위 정하기', '도면 그림의 입체 복원은 제외하고, 확정한 치수로 그리기로 함'),
    (BLUE, '모양 만들기', '플랜지·링·축은 원통을 잇고, 판재는 네모난 판으로 그림'),
    (BLUE, '돌려 보기', '앞·옆 보기, 회전, 확대, 속 비춰 보기'),
    (BLUE, '근거 표시', '「가정한 것」과 「그리지 않은 것」을 그림 아래에 적음'),
    (LAB, '부피로 검증', '그린 모양의 부피가 정답 부피와 0.5% 안에서 같은지 자동 검사'),
    (FIX, '리뷰 반영', '지적 19건. 깊이 표기를 무시한 내경, 화면 멈춤')]),
    shot('box-flange', 134, '확정한 값 Ø120, Ø70, Ø40 H7, 80, 14, 6-Ø14, PCD 95로 그린 플랜지', 44) + checks('Step 11 확인 항목', ['값이 모자라면 그리지 않고 필요한 값을 알려 준다', '가정한 것과 그리지 않은 것이 함께 나온다', '확정한 값을 고치면 모양도 바뀐다'])) +
    trio([('box-front', 78, '앞에서: 구멍 6개를 같은 간격으로', 12), ('box-through', 78, '속 비춰 보기: 내경과 구멍', 12), ('box-shaft', 78, '축: Ø30·Ø45·Ø35, 전체 길이 180', 12), ('box-plate', 78, '판재: 150 × 90 × 10, 구멍은 제외', 12)]) +
    '<h2>따라 해 보기 (sample-data/basic/pdf의 P01_A.pdf)</h2><div class="flow"><div><b>① 등록</b>도면을 넣고 판독을 기다림</div><span>→</span><div><b>② 종류</b>「이 종류로 분석」 누르기</div><span>→</span><div><b>③ 역할</b>「제안 적용」. 빈 역할은 직접 고르기</div><span>→</span><div><b>④ 확정</b>도면과 비교하며 Enter</div><span>→</span><div><b>⑤ 확인</b>3D에서 크기와 구멍 비교</div></div>' + asks([
    ('11-1 검토 · Plan', '[도면]의 대략적인 3D 모양을 보여 줄 수 있는지 검토해 줘. 믿을 수 있게 그릴 수 있는 부품과 그릴 수 없는 부품을 나누고, 무료로 되는지도 알려 줘. 아직 만들지 마.'),
    ('11-2 모양', '사람이 확정한 치수로만 [플랜지·링·축·판재]를 그려 줘. 값이 모자라거나 맞지 않으면 그리지 말고 필요한 값을 알려 줘. 가정한 것과 그리지 않은 것을 모두 적어.'),
    ('11-3 검증', '그린 모양의 부피를 따로 계산한 값과 비교하는 자동 검사를 만들고, 외부 연결이 없는지도 확인해 줘.')]) +
    '<h2>리뷰와 시험에서 찾은 문제</h2>' + table(['문제', '수정'], [
    ['깊이 10인 내경을 끝까지 뚫린 것으로 그림', '개수·깊이가 적힌 값은 내경으로 쓰지 않음. 중량도 함께 수정'],
    ['구멍 수를 수천 개로 잘못 읽으면 화면이 멈춤', '200개가 넘으면 그리지 않고 이유를 적음'],
    ['그래픽 연결이 끊기면 화면이 끝없이 길어짐', '그림을 바로 정리하고 「다시 시도」 단추 표시']], [48, 52]) + two(
    box('', '그리지 않는 것', '<p>기타 부품, 막힌 원판, 판재와 축의 구멍 위치, 나사·모따기·홈. 나사도 있으면 PCD가 어느 쪽 것인지 알 수 없어 플랜지 구멍도 그리지 않습니다. <b>제작·검사용이 아닙니다.</b></p>'),
    box('orange', '미리 넣을 문장 → 11-2', '<p>그림은 숫자보다 믿기 쉬워 더 위험합니다. <b>「표기를 무시하고 그리는 경우가 없는지, 틀린 모양이 맞는 것처럼 나오는 입력을 먼저 찾아 줘.」</b></p>')))

p11 = page('Step 12 · 활용', '실측 비교와 정기 점검, 사용 순서', '기록은 정확하게, 판단은 사람이', two('<h2>Step 12 실제 진행 순서</h2>' + steps([
    (LAB, '다음 기능 고르기', '다섯 가지 제안 가운데 도면과 가장 가까운 것을 고름'),
    (BLUE, '실측 비교', '확정한 공차 치수를 골라 잰 값과 비교. 사용 한계는 사람이 정함'),
    (BLUE, '점검·교체 일정', '주기를 정하면 기한이 다가온 일과 지난 일을 알림'),
    (BLUE, '교체 기록', '교체 전에 잰 값은 새 부품의 판단에서 뺌'),
    (FIX, '리뷰 반영', '지적 16건을 고친 뒤 재확인을 받아 5건을 더 고침')]),
    shot('gauge', 138, '가상 실측값. 도면 공차(초록 띠)는 벗어났지만 사용 한계 안입니다.')) + asks([
    ('12-1 제안 · Plan', '[예지보전]에 더하면 좋을 기능을 5개 제안해 줘. 이미 있는 기능과의 차이, 필요한 자료, 지금 하지 않을 것과 이유도 적어. 아직 만들지 마.'),
    ('12-2 실측과 일정', '확정한 [공차 치수]와 잰 값을 비교하고 [점검·교체] 주기를 관리하게 해 줘. 사용 한계는 사람이 정하고, 없으면 계속 써도 되는지 말하지 마.')]) +
    '<h2>리뷰에서 찾은 문제 (CRITICAL·HIGH 3건)</h2>' + table(['문제', '수정'], [
    ['0 ±0.1 같은 치수를 넣으면 백업 전체를 복원하지 못함', '복원할 수 없는 값은 저장할 때 막음'],
    ['1번 구멍의 이상이 2번 구멍의 정상 값 때문에 사라짐', '「1번 구멍」처럼 자리마다 따로 기록'],
    ['교체한 날 잰 헌 부품의 값을 새 부품으로 판단함', '그날 잰 값마다 어느 부품인지 고름']], [54, 46]) +
    two(checks('Step 12 확인 항목', ['사용 한계가 없으면 써도 된다고 말하지 않는다', '교체한 뒤에는 옛 값으로 판단하지 않는다', '도면이 바뀌면 다시 확인하라고 알린다']), box('orange', '미리 넣을 문장 → 12-2', '<p><b>「저장한 자료가 백업에서 그대로 돌아오는지와, 정상 값이 다른 곳의 이상을 가리는 경우가 없는지 자동 검사로 확인해 줘.」</b></p>')) +
    '''<div class="sec"><span class="tag blue">활용</span><h1>완성된 시스템 사용 순서</h1><span class="side">읽고 제안하는 것은 시스템, 확정은 사람</span></div>''' + table(['상황', '사용 순서', '주의할 점'], [
    ['<b>새 도면을 받았을 때</b>', '도면 등록 → 점검 결과 처리 → 값 확정', '신뢰도가 높아도 도면과 비교'],
    ['<b>중량과 모양을 볼 때</b>', '항목 분석 → 종류와 역할 → 중량, 3D 미리보기', '모양을 단순하게 본 어림값'],
    ['<b>비슷한 도면을 찾을 때</b>', '유사 후보 → 두 도면 비교 → 동일품 판정', '모양은 비교하지 않음'],
    ['<b>도면을 정리할 때</b>', '분류 정리 → 제안 확정 → CSV 내려받기', '한 파일에 분류는 하나'],
    ['<b>전문 솔루션에 넘길 때</b>', '비교 대상 고르기 → 전달 자료 → ZIP', '원본을 반출해도 되는지 확인'],
    ['<b>설비에 이상이 있을 때</b>', '예지보전 → 센서 CSV → 의심 부품의 도면 → 알림 처리', '고장 원인은 판정하지 않음'],
    ['<b>정기 점검을 할 때</b>', '예지보전 → 기한이 된 일 → 실측값 저장 → 「했음」', '언제 한계에 닿을지는 예측하지 않음']], [23, 45, 32], 'plan use') + '<div class="three">' + box('blue', '처음 쓰는 날 연습', '<p>샘플 도면을 불러와 플랜지 1장의 값을 확정하고, 3D 모양과 가상 설비의 알림까지 보세요.</p>') + box('', '자료 보관', '<p><b>지금 쓰는 브라우저에만</b> 저장되고 자동으로 공유되지 않습니다. 매주 설정에서 <b>백업 파일</b>을 내려받아 두세요.</p>') +
    box('green', '현장에서 쓰기 전에 남은 일', '<p><b>실제 도면</b> 10~20장으로 정확도 확인, 실제 센서 기록으로 알림 기준 확인, 전문 솔루션의 입력 규격 맞추기</p>') + '</div>')

CSS = '''@page{size:595pt 842pt;margin:0}*{box-sizing:border-box}body{margin:0;font:9.5pt/1.55 "Apple SD Gothic Neo",sans-serif;color:#1b222c;word-break:keep-all;-webkit-print-color-adjust:exact;print-color-adjust:exact}
.page{position:relative;width:595pt;height:842pt;padding:24pt 34pt 34pt;overflow:hidden;break-after:page}.page:last-child{break-after:auto}.body{display:flex;flex-direction:column;justify-content:space-between;height:784pt}.body>*{flex:none}
h1,h2,h3,p,ol,ul,figure{margin:0}h1{font:800 18pt/1.2 NanumSquare,"NanumSquare ExtraBold",sans-serif;letter-spacing:-.4pt}h2{font-size:11.4pt;margin:0 0 3pt}h3{font-size:10.5pt;margin-bottom:2.5pt}
.top,.sec{display:flex;align-items:center;gap:9pt;border-bottom:1.5pt solid #1b2430;padding-bottom:7pt}.sec{padding-bottom:5pt}.sec h1{font-size:14.5pt}.side{margin-left:auto;color:#5b6573;font-size:8.4pt}.tag{background:#1b2430;color:#fff;font-weight:700;font-size:8.2pt;border-radius:3pt;padding:2pt 6pt;white-space:nowrap}.tag.blue{background:#2d59cc}.tag.teal{background:#14807c}
.qr{flex:none;display:block}.qr img{display:block;width:100%}.top .qr{width:36pt;margin:-4pt 0 -2pt 6pt}.cover .qr{width:74pt;background:#fff;border-radius:4pt;padding:8pt;align-self:center}.cover{display:flex;gap:14pt;background:#2d59cc;color:#fff;margin:-24pt -34pt 0;padding:22pt 34pt 15pt}.cover>div:first-child{flex:1}.cover h1{font-size:24pt;margin:3pt 0 7pt}.kicker{font-weight:700;color:#dce6ff}.fields{width:134pt;align-self:center}.fields p{border-bottom:.7pt solid #c9d6fb;padding:7pt 0 3pt}
.two{display:grid;grid-template-columns:1fr 1fr;gap:9pt}.two.wide{grid-template-columns:1.2fr 1fr}.two>div{display:flex;flex-direction:column;gap:6pt}.two>div>.box:last-child,.memo{flex:1}.three{display:grid;grid-template-columns:repeat(3,1fr);gap:8pt}
.box{background:#f2f4f2;border-radius:4pt;padding:7pt 9pt}.box.blue{background:#e5ebf9;border-left:3pt solid #2d59cc}.box.green{background:#e1f2e7}.box.sky{background:#dceff3}.box.orange{background:#f8e8dd;border-left:3pt solid #ba531c}.orange h3{color:#ba531c}.box ol,.box ul{padding-left:13pt}.dim{color:#5b6573;margin-top:3pt}.key{display:flex;align-items:center;gap:5pt}.key i{width:8pt;height:8pt;border-radius:50%}i.b{background:#2d59cc}i.o{background:#ba531c}i.t{background:#14807c}
.box .check{list-style:none;padding:0}.check li{padding-left:13pt;position:relative}.check li:before{content:"";position:absolute;left:0;top:2.6pt;width:7pt;height:7pt;border:.8pt solid #24925a}
.steps{list-style:none;padding:0}.steps li{display:flex;gap:7pt;padding:3.4pt 0;border-bottom:.6pt solid #c8d0db}.steps i{flex:none;width:14pt;height:14pt;border-radius:50%;color:#fff;font:700 7.8pt/14pt "Apple SD Gothic Neo";text-align:center}
table{width:100%;border-collapse:collapse;table-layout:fixed;font-size:9.2pt}th{text-align:left;color:#5b6573;font-size:8.5pt;border-bottom:1pt solid #1b2430;padding:2.5pt 5pt}td{border-bottom:.6pt solid #c8d0db;padding:3pt 5pt;vertical-align:top}.plan td{padding:1.5pt 5pt}.plan.use td{padding:1.8pt 5pt}.plan td:nth-child(n+4),.plan th:nth-child(n+4){text-align:center}
.ask{background:#1b2430;color:#fff;border-radius:4pt;padding:5pt 8pt;margin-top:6pt}.ask b{color:#a9bcf2;margin-right:5pt;font-size:8.9pt}.two .ask{margin:0;flex:1}
.flow{display:flex;align-items:stretch;gap:4pt}.flow div{flex:1;background:#f2f4f2;border-radius:4pt;padding:5pt 7pt;color:#48525f;font-size:8.9pt}.flow b{display:block;color:#1b222c;font-size:9.5pt}.flow span{align-self:center;color:#5b6573}
.shot{border:.7pt solid #b9c3d2;border-radius:4pt;overflow:hidden;background:#fff}.shot img{display:block}.shot.inset{padding:5pt 5pt 0}figcaption{color:#5b6573;font-size:7.8pt;margin-top:2pt}.pair{display:grid;grid-template-columns:1fr 1fr;gap:6pt}
.trio{display:grid;grid-template-columns:repeat(4,1fr);gap:7pt}.memo{border:.8pt solid #b9c3d2;border-radius:4pt;padding:7pt 9pt;min-height:56pt}footer{position:absolute;left:34pt;right:34pt;bottom:15pt;display:flex;justify-content:space-between;color:#5b6573;font-size:7.6pt}'''
# 제목과 바로 뒤의 표·흐름을 한 덩어리로 묶어, 남는 여백이 그 사이로 들어가지 않게 한다.
group = lambda body: re.sub(r'(<h2>[^<]*</h2>\s*)(<table.*?</table>|<div class="flow">.*?</div></div>)', r'<div class="group">\1\2</div>', body, flags=re.S)
pages = [group(x) for x in [cover, p2, p4, p5, p7, p9, p10, p11]]
html = f'<!DOCTYPE html><html lang="ko"><head><meta charset="utf-8"><title>{NAME} 참가자 가이드</title><style>{CSS}</style></head><body>' + ''.join(f'<section class="page"><div class="body">{b}</div><footer><span>참가자 가이드 · {NAME} · 실제 개발 순서 따라 하기</span><span>{n} / {len(pages)}</span></footer></section>' for n, b in enumerate(pages, 1)) + '</body></html>'
Path(__file__).with_name('guide.html').write_text(html, encoding='utf-8')
