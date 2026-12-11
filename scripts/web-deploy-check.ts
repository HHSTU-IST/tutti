#!/usr/bin/env node
// 网页版运行自检：账号表、历史泄露口令、会话存储、运行数据目录。
// 启动服务前跑一遍（或接进自己的部署流程）：每项打印 [OK] / [!!] / [提示]，有 [!!] 时退出码为 1。
const auth = require("../web/lib/auth.ts");
const uploadRules = require("../web/lib/upload-rules.ts");
const { DATA_DIR, ensureWritable, isInsideAppDir } = require("../web/lib/data-dir.ts");
const { deploymentWarnings } = require("../web/lib/deployment-warnings.ts");
const openLogin = require("../web/lib/open-login.ts");
const examExport = require("../web/lib/exam-export.ts");
const { createReporter } = require("./check-report.ts");

const reporter = createReporter();

// 各 check 统一用 report(条件, 标题, 详情) 记录，输出与退出码交给 report 模块。
const report = (passed, title, detail) => reporter.report(passed ? "ok" : "fail", title, detail);

function checkAccounts() {
  // 免登录形态（单文件二进制的默认）下这两项不构成问题：账号表整份不存在也照常可用。
  // 照常报 [!!] 会把人支去跑一次没用的 accounts init，甚至怀疑程序坏了。
  if (openLogin.OPEN_LOGIN) {
    reporter.report(
      "hint",
      "登录校验已关闭",
      "当前免登录，账号表可以不存在。要让这个端口对别人开放，应恢复口令：" +
        "TUTTI_OPEN_LOGIN=0 并重启，再执行 node scripts/manage-accounts.ts init。\n" +
        `当前取值：TUTTI_OPEN_LOGIN=${process.env.TUTTI_OPEN_LOGIN || "未设置（按运行形态判定）"}`,
    );
    return;
  }

  let users = [];
  try {
    users = auth.readAccounts().users;
  } catch (error) {
    report(false, "账号表可解析", `读取 ${auth.ACCOUNTS_PATH} 失败：${error.message}`);
    return;
  }

  report(
    users.length > 0,
    "账号表已初始化",
    users.length
      ? `${users.length} 个账号：${users.map((user) => user.username).join("、")}\n服务端读取：${auth.ACCOUNTS_PATH}`
      : "账号表为空，先执行 node scripts/manage-accounts.ts init",
  );

  const risky = auth.findUsersWithDefaultPassword();
  report(
    risky.length === 0,
    "无账号使用已公开的历史口令",
    risky.length
      ? `命中 admin2026 / demo2026（这两个值曾随 data/accounts.json 进 git 历史，已被还原）：${risky.join("、")}\n` +
          "服务端会直接拒绝这些账号登录（403）。\n" +
          `处理：node scripts/manage-accounts.ts passwd ${risky[0]} --random，然后重启服务；` +
          "本地演示要放行才设 TUTTI_ALLOW_LEAKED_PASSWORDS=1"
      : "未检出已公开的历史口令",
  );
}

function checkSessionStore() {
  const store = auth.sessionStoreInfo();
  const ok = store.store === "file";

  report(
    ok,
    "会话存储可跨重启",
    ok
      ? `会话目录：${store.dir}\n重启不掉线；多实例把 TUTTI_DATA_DIR 指向同一持久化目录即共享会话，否则需自己接 Redis 等共享存储`
      : "当前为进程内存：重启即全员掉线\n未设置时默认就是 file，请检查是否显式设成了 TUTTI_SESSION_STORE=memory",
  );

  // 会话能共享，不代表练习也能共享：这是单实例设计里最容易被多实例部署踩到的坑，
  // 直接取 deploymentWarnings 的 quiz-single-instance 文案，与启动日志一处说话（审计 N12）。
  const quizHint = deploymentWarnings(store).find((item) => item.code === "quiz-single-instance");
  reporter.hint("进行中的练习不跨实例", quizHint.message);
}

function checkDataDir() {
  if (!ensureWritable(DATA_DIR)) {
    report(
      false,
      "数据目录可写",
      `目录不可写：${DATA_DIR}\n用 TUTTI_DATA_DIR 指到一个可写目录，否则上传规则、学员作业与登录会话都存不住`,
    );
    return;
  }

  // 默认就落在 web/data：单机跑够用，但更新代码时容易被一并换掉，所以只提示、不算失败。
  if (isInsideAppDir(DATA_DIR)) {
    reporter.hint(
      "运行数据位置",
      `数据目录在应用目录内：${DATA_DIR}\n` +
        `上传规则：${uploadRules.RULES_PATH}\n学员作业：${uploadRules.UPLOADS_DIR}\n` +
        "更新代码（重新拉取或覆盖部署）会连会话、上传规则与作业一起换掉；想长期保留就把 TUTTI_DATA_DIR 指到应用目录之外，" +
        "再用登录后的 GET /api/health 的 dataDirBoots / dataDirFirstBootAt 复核重启后有没有被重置（未登录只回 status/uptimeSec）。",
    );
    return;
  }

  report(
    true,
    "运行数据在应用目录之外",
    `数据目录：${DATA_DIR}\n上传规则：${uploadRules.RULES_PATH}\n学员作业：${uploadRules.UPLOADS_DIR}`,
  );
}

// 出卷链路自检：模板与考试配置读得到、课程配得上模板、卷子在内存里拼得起来。
// 单文件版最典型的故障是「exe 用旧的 build-sea 打的，快照里没有 templates 资产」——
// 这种问题在网页上要点到「生成试卷」才炸，部署阶段就该红出来。
function checkExamTemplates() {
  try {
    const options = examExport.examCandidates();
    if (!options.courses.length) {
      return report(false, "试卷导出可用", "templates/examif.json 里没有可导出的课程记录");
    }

    const lines = [];
    for (const course of options.courses) {
      const paper = examExport.buildExamPaper({
        courseCode: course.id,
        templateKey: course.templateKeys[0],
      });
      const questionTotal = Object.values(paper.counts).reduce(
        (sum: number, value: unknown) => sum + Number(value || 0),
        0,
      );
      lines.push(
        `${course.id}：${paper.spec.courseName} ${questionTotal} 题 / ${paper.totalScore} 分`,
      );
    }

    return report(true, "试卷导出可用", lines.join("\n"));
  } catch (error) {
    return report(false, "试卷导出可用", error.message);
  }
}

function main() {
  console.log("网页版运行自检（对应 docs/development.md 的「部署清单 · 网页版」）\n");

  checkAccounts();
  checkSessionStore();
  checkDataDir();
  checkExamTemplates();

  reporter.print();
}

main();
