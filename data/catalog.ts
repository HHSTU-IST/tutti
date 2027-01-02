export interface CourseCatalogEntry {
  id: string;
  title: string;
  topicCount: number;
  questionTotal: number;
}

// 小程序首页只带这份轻量课程目录（标题 / 专题数 / 题量），与 data/topic-*.ts 逐项核对后入库；
// 改题库时须同步刷新本文件（scripts/topic-bank.test.ts 会校验一致性）。
// 网页端与 Go 单文件仍直接读 data/topic-*.ts，不依赖本文件。
export const COURSE_CATALOG: CourseCatalogEntry[] = [
  {"id":"py","title":"Python 课程","topicCount":9,"questionTotal":162},
  {"id":"408-ac","title":"计算机组成原理","topicCount":5,"questionTotal":357},
  {"id":"408-al","title":"数据结构","topicCount":12,"questionTotal":323},
  {"id":"ai-cv","title":"图像处理课程","topicCount":26,"questionTotal":442},
  {"id":"ai-ml","title":"机器学习课程","topicCount":11,"questionTotal":486},
  {"id":"408-nw","title":"计算机网络","topicCount":5,"questionTotal":353},
  {"id":"408-os","title":"操作系统课程","topicCount":6,"questionTotal":480},
];
