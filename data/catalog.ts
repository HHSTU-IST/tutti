export interface CourseCatalogEntry {
  id: string;
  title: string;
  topicCount: number;
  questionTotal: number;
}

// 本文件由 scripts/build-miniprogram-packages.ts 依据 data/topic-*.ts 生成，勿手改（改完题库跑 npm run build:mp）。
// 小程序主包只带这份轻量课程目录（标题 / 专题数 / 题量）；完整题库在各自分包 images/<id>/data/ 下，
// 网页端与组卷脚本仍直接读 data/topic-*.ts，不依赖本文件。
export const COURSE_CATALOG: CourseCatalogEntry[] = [
  {"id":"py","title":"Python 课程","topicCount":9,"questionTotal":162},
  {"id":"408-ac","title":"计算机组成原理","topicCount":5,"questionTotal":357},
  {"id":"408-al","title":"数据结构","topicCount":12,"questionTotal":323},
  {"id":"ai-cv","title":"图像处理课程","topicCount":26,"questionTotal":442},
  {"id":"ai-ml","title":"机器学习课程","topicCount":11,"questionTotal":486},
  {"id":"408-nw","title":"计算机网络","topicCount":5,"questionTotal":353},
  {"id":"408-os","title":"操作系统课程","topicCount":6,"questionTotal":480},
];
