import { initTargets, runInit } from "./commands/init.js";
import { Command, Option } from "commander";
import chalk from "chalk";
import { runSearch } from "./commands/search.js";
import { runInfo } from "./commands/info.js";
import { runAdd } from "./commands/add.js";
import { runList } from "./commands/list.js";
import { runUpdate } from "./commands/update.js";
import { runRemove } from "./commands/remove.js";
import { runUpgrade } from "./commands/upgrade.js";
import { runDoctor } from "./commands/doctor.js";

const program = new Command();

program
  .name("skillbrew")
  .description("AI Agent Skill Package Manager — 검색, 조회, 설치, 목록")
  .version("0.2.1");

program
  .command("init")
  .description("Skillbrew 메타 스킬 등록 (기본값: 현재 프로젝트에서 자동 감지)")
  .addOption(new Option("-t, --target <agent>", "등록할 에이전트").choices(initTargets).conflicts("all"))
  .option("--all", "현재 범위의 모든 에이전트에 등록 (Hermes는 --global 필요)")
  .option("-g, --global", "사용자 홈에 등록")
  .option("-f, --force", "기존 Skillbrew 메타 스킬을 최신 버전으로 덮어쓰기", false)
  .action(opts => runInit(opts, program.version()!));

program
  .command("search")
  .description("이름·설명·태그로 스킬 검색 (기본 10개, --page/--limit/--all 지원)")
  .argument("<keywords...>", "검색 키워드 (공백으로 여러 단어 입력 가능)")
  .option("-l, --limit <number>", "페이지당 출력 개수", "10")
  .option("-p, --page <number>", "페이지 번호 (1부터 시작)", "1")
  .option("-a, --all", "전체 결과 한 번에 표시", false)
  .option("--lang <lang>", "설명 표시 언어 (en|ko|ja|zh, 기본값: 시스템 언어 자동 감지)")
  .action(runSearch);

program
  .command("info")
  .description("스킬 상세 정보 및 설치될 파일 미리보기")
  .argument("<skill-id>", "스킬 ID")
  .option("--lang <lang>", "설명 표시 언어 (en|ko|ja|zh, 기본값: 시스템 언어 자동 감지)")
  .action(runInfo);

program
  .command("add")
  .description("스킬 설치 (다중 ID 가능, --global 로 전역 설치)")
  .argument("<skill-ids...>", "스킬 ID (공백으로 여러 개)")
  .option("-t, --target <target>", "설치 타깃 (미지정 시 현재 범위의 에이전트 자동 감지, 없으면 claude)")
  .option("-g, --global", "전역(사용자 홈) 설치 — 모든 프로젝트에서 사용", false)
  .option("--dir <path>", "custom 타깃의 설치 기준 디렉터리")
  .option("-f, --force", "미지원 타깃/기존 파일 덮어쓰기 허용", false)
  .action(runAdd);

program
  .command("update")
  .description("원격 레지스트리 메타데이터 갱신 (최신 스킬 검색/설치)")
  .option("--url <url>", "사용자 지정 HTTPS 레지스트리 주소")
  .action(runUpdate);

program
  .command("upgrade")
  .description("설치된 스킬을 레지스트리 최신 버전으로 업데이트")
  .argument("[skill-ids...]", "특정 스킬 ID만 업데이트 (생략 시 전체 확인)")
  .option("-g, --global", "전역 설치본 대상", false)
  .option("--check", "업데이트 가능한 스킬만 확인 (파일 변경 없음)", false)
  .action(runUpgrade);

program
  .command("remove")
  .description("설치된 스킬 제거")
  .argument("<skill-ids...>", "스킬 ID")
  .option("-g, --global", "전역 설치본 제거", false)
  .action(runRemove);

program
  .command("list")
  .description("현재 프로젝트에 설치된 스킬 목록")
  .action(runList);

program
  .command("doctor")
  .description("에이전트 감지, 메타 스킬 상태, 레지스트리 캐시 진단")
  .action(() => runDoctor(program.version()!));

// 알 수 없는 명령어 → 친절한 에러
program.on("command:*", (args: string[]) => {
  console.error(chalk.red(`✗ 알 수 없는 명령어: ${args[0]}`));
  console.error(chalk.dim("사용 가능: init, search, info, add, list, update, upgrade, remove, doctor"));
  process.exitCode = 1;
});

program.parseAsync(process.argv).catch((err: Error) => {
  console.error(chalk.red(`✗ ${err.message}`));
  process.exit(1);
});
