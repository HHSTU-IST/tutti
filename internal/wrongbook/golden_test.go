package wrongbook

// Code generated from the pre-deletion Node differential run. DO NOT EDIT BY HAND.
//
// 与 web/wrong-book.ts 的逐字节差分基线，捕获自删除前的真实 Node 模块（同一批用例、
// 同一个虚拟时钟）。Go 实现必须继续产出同样的日志与落盘字节；改实现若让这里变红，
// 先确认新字节是不是有意的格式变更，再统一更新本文件。

type goldenRun struct {
	log   []string
	files map[string]string
}

var goldenBook = map[string]goldenRun{
	"记录错题": {
		log: []string{
			"{\"id\":\"408:os:choose:7\",\"qid\":\"os:choose:7\",\"courseId\":\"408\",\"courseTitle\":\"操作系统\",\"topicKey\":\"proc\",\"topicName\":\"进程管理\",\"type\":\"choose\",\"typeName\":\"单选题\",\"difficulty\":\"中等\",\"question\":\"下列哪项是进程调度单位？\",\"options\":[{\"value\":\"A\",\"text\":\"程序😀\"},{\"value\":\"B\",\"text\":\"线程\"},{\"value\":\"C\",\"text\":\"文件\"},{\"value\":\"D\",\"text\":\"寄存器\"}],\"correctValue\":\"B\",\"correctText\":\"B. 线程\",\"explain\":\"进程是资源分配单位。\",\"lastWrongValue\":\"B\",\"lastWrongText\":\"B. 线程\",\"wrongCount\":1,\"firstWrongAt\":1766400000456,\"lastWrongAt\":1766400000456}",
			"{\"id\":\"408:os:choose:7\",\"qid\":\"os:choose:7\",\"courseId\":\"408\",\"courseTitle\":\"操作系统\",\"topicKey\":\"proc\",\"topicName\":\"进程管理\",\"type\":\"choose\",\"typeName\":\"单选题\",\"difficulty\":\"中等\",\"question\":\"下列哪项是进程调度单位？\",\"options\":[{\"value\":\"A\",\"text\":\"程序😀\"},{\"value\":\"B\",\"text\":\"线程\"},{\"value\":\"C\",\"text\":\"文件\"},{\"value\":\"D\",\"text\":\"寄存器\"}],\"correctValue\":\"B\",\"correctText\":\"B. 线程\",\"explain\":\"进程是资源分配单位。\",\"lastWrongValue\":\"A\",\"lastWrongText\":\"A. 程序😀\",\"wrongCount\":2,\"firstWrongAt\":1766400000456,\"lastWrongAt\":1766400005456}",
			"{\"id\":\"408:os:fill:1\",\"qid\":\"os:fill:1\",\"courseId\":\"408\",\"courseTitle\":\"408\",\"topicKey\":\"mem\",\"topicName\":\"\",\"type\":\"fill\",\"typeName\":\"填空题\",\"difficulty\":\"\",\"question\":\"虚拟页式存储管理中，页面置换算法 FIFO 的全称是____。\",\"options\":[],\"correctValue\":\"先进先出\",\"correctText\":\"先进先出\",\"explain\":\"暂无解析\",\"lastWrongValue\":\"先近后出\",\"lastWrongText\":\"先近后出\",\"wrongCount\":1,\"firstWrongAt\":1766400009456,\"lastWrongAt\":1766400009456}",
			"[{\"id\":\"408:os:fill:1\",\"qid\":\"os:fill:1\",\"courseId\":\"408\",\"courseTitle\":\"408\",\"topicKey\":\"mem\",\"topicName\":\"\",\"type\":\"fill\",\"typeName\":\"填空题\",\"difficulty\":\"\",\"question\":\"虚拟页式存储管理中，页面置换算法 FIFO 的全称是____。\",\"options\":[],\"correctValue\":\"先进先出\",\"correctText\":\"先进先出\",\"explain\":\"暂无解析\",\"lastWrongValue\":\"先近后出\",\"lastWrongText\":\"先近后出\",\"wrongCount\":1,\"firstWrongAt\":1766400009456,\"lastWrongAt\":1766400009456},{\"id\":\"408:os:choose:7\",\"qid\":\"os:choose:7\",\"courseId\":\"408\",\"courseTitle\":\"操作系统\",\"topicKey\":\"proc\",\"topicName\":\"进程管理\",\"type\":\"choose\",\"typeName\":\"单选题\",\"difficulty\":\"中等\",\"question\":\"下列哪项是进程调度单位？\",\"options\":[{\"value\":\"A\",\"text\":\"程序😀\"},{\"value\":\"B\",\"text\":\"线程\"},{\"value\":\"C\",\"text\":\"文件\"},{\"value\":\"D\",\"text\":\"寄存器\"}],\"correctValue\":\"B\",\"correctText\":\"B. 线程\",\"explain\":\"进程是资源分配单位。\",\"lastWrongValue\":\"A\",\"lastWrongText\":\"A. 程序😀\",\"wrongCount\":2,\"firstWrongAt\":1766400000456,\"lastWrongAt\":1766400005456}]",
		},
		files: map[string]string{
			"859ff3c94650b484cd7ab1c2b1df173f.json": "{\n  \"version\": 1,\n  \"username\": \"stu01\",\n  \"updatedAt\": 1766400009456,\n  \"entries\": [\n    {\n      \"id\": \"408:os:fill:1\",\n      \"qid\": \"os:fill:1\",\n      \"courseId\": \"408\",\n      \"courseTitle\": \"408\",\n      \"topicKey\": \"mem\",\n      \"topicName\": \"\",\n      \"type\": \"fill\",\n      \"typeName\": \"填空题\",\n      \"difficulty\": \"\",\n      \"question\": \"虚拟页式存储管理中，页面置换算法 FIFO 的全称是____。\",\n      \"options\": [],\n      \"correctValue\": \"先进先出\",\n      \"correctText\": \"先进先出\",\n      \"explain\": \"暂无解析\",\n      \"lastWrongValue\": \"先近后出\",\n      \"lastWrongText\": \"先近后出\",\n      \"wrongCount\": 1,\n      \"firstWrongAt\": 1766400009456,\n      \"lastWrongAt\": 1766400009456\n    },\n    {\n      \"id\": \"408:os:choose:7\",\n      \"qid\": \"os:choose:7\",\n      \"courseId\": \"408\",\n      \"courseTitle\": \"操作系统\",\n      \"topicKey\": \"proc\",\n      \"topicName\": \"进程管理\",\n      \"type\": \"choose\",\n      \"typeName\": \"单选题\",\n      \"difficulty\": \"中等\",\n      \"question\": \"下列哪项是进程调度单位？\",\n      \"options\": [\n        {\n          \"value\": \"A\",\n          \"text\": \"程序😀\"\n        },\n        {\n          \"value\": \"B\",\n          \"text\": \"线程\"\n        },\n        {\n          \"value\": \"C\",\n          \"text\": \"文件\"\n        },\n        {\n          \"value\": \"D\",\n          \"text\": \"寄存器\"\n        }\n      ],\n      \"correctValue\": \"B\",\n      \"correctText\": \"B. 线程\",\n      \"explain\": \"进程是资源分配单位。\",\n      \"lastWrongValue\": \"A\",\n      \"lastWrongText\": \"A. 程序😀\",\n      \"wrongCount\": 2,\n      \"firstWrongAt\": 1766400000456,\n      \"lastWrongAt\": 1766400005456\n    }\n  ]\n}\n",
		},
	},
	"答错展示": {
		log: []string{
			"{\"id\":\"408:os:choose:7\",\"qid\":\"os:choose:7\",\"courseId\":\"408\",\"courseTitle\":\"操作系统\",\"topicKey\":\"proc\",\"topicName\":\"进程管理\",\"type\":\"choose\",\"typeName\":\"单选题\",\"difficulty\":\"中等\",\"question\":\"下列哪项是进程调度单位？\",\"options\":[{\"value\":\"A\",\"text\":\"程序😀\"},{\"value\":\"B\",\"text\":\"线程\"},{\"value\":\"C\",\"text\":\"文件\"},{\"value\":\"D\",\"text\":\"寄存器\"}],\"correctValue\":\"B\",\"correctText\":\"B. 线程\",\"explain\":\"进程是资源分配单位。\",\"lastWrongValue\":\"C\",\"lastWrongText\":\"C. 文件\",\"wrongCount\":1,\"firstWrongAt\":1766400000456,\"lastWrongAt\":1766400000456}",
			"{\"id\":\"408:os:choose:7\",\"qid\":\"os:choose:7\",\"courseId\":\"408\",\"courseTitle\":\"操作系统\",\"topicKey\":\"proc\",\"topicName\":\"进程管理\",\"type\":\"choose\",\"typeName\":\"单选题\",\"difficulty\":\"中等\",\"question\":\"下列哪项是进程调度单位？\",\"options\":[{\"value\":\"A\",\"text\":\"程序😀\"},{\"value\":\"B\",\"text\":\"线程\"},{\"value\":\"C\",\"text\":\"文件\"},{\"value\":\"D\",\"text\":\"寄存器\"}],\"correctValue\":\"B\",\"correctText\":\"B. 线程\",\"explain\":\"进程是资源分配单位。\",\"lastWrongValue\":\"\",\"lastWrongText\":\"Z\",\"wrongCount\":1,\"firstWrongAt\":1766400000456,\"lastWrongAt\":1766400000456}",
			"{\"id\":\"408:os:choose:7\",\"qid\":\"os:choose:7\",\"courseId\":\"408\",\"courseTitle\":\"操作系统\",\"topicKey\":\"proc\",\"topicName\":\"进程管理\",\"type\":\"choose\",\"typeName\":\"单选题\",\"difficulty\":\"中等\",\"question\":\"下列哪项是进程调度单位？\",\"options\":[{\"value\":\"A\",\"text\":\"程序😀\"},{\"value\":\"B\",\"text\":\"线程\"},{\"value\":\"C\",\"text\":\"文件\"},{\"value\":\"D\",\"text\":\"寄存器\"}],\"correctValue\":\"B\",\"correctText\":\"B. 线程\",\"explain\":\"进程是资源分配单位。\",\"lastWrongValue\":\"\",\"lastWrongText\":\"\",\"wrongCount\":1,\"firstWrongAt\":1766400000456,\"lastWrongAt\":1766400000456}",
			"{\"id\":\"408:os:fill:1\",\"qid\":\"os:fill:1\",\"courseId\":\"408\",\"courseTitle\":\"408\",\"topicKey\":\"mem\",\"topicName\":\"\",\"type\":\"fill\",\"typeName\":\"填空题\",\"difficulty\":\"\",\"question\":\"虚拟页式存储管理中，页面置换算法 FIFO 的全称是____。\",\"options\":[],\"correctValue\":\"先进先出\",\"correctText\":\"先进先出\",\"explain\":\"暂无解析\",\"lastWrongValue\":\"\",\"lastWrongText\":\"\",\"wrongCount\":1,\"firstWrongAt\":1766400000456,\"lastWrongAt\":1766400000456}",
			"{\"id\":\"408:os:essay:2\",\"qid\":\"os:essay:2\",\"courseId\":\"408\",\"courseTitle\":\"408\",\"topicKey\":\"io\",\"topicName\":\"\",\"type\":\"essay\",\"typeName\":\"解答题\",\"difficulty\":\"\",\"question\":\"简述抖动现象。\",\"options\":[],\"correctValue\":\"缺页率过高导致反复换页。\",\"correctText\":\"缺页率过高导致反复换页。\",\"explain\":\"解析见教材。\",\"lastWrongValue\":\"\",\"lastWrongText\":\"自评未掌握\",\"wrongCount\":1,\"firstWrongAt\":1766400000456,\"lastWrongAt\":1766400000456}",
			"{\"id\":\"408:os:essay:2\",\"qid\":\"os:essay:2\",\"courseId\":\"408\",\"courseTitle\":\"408\",\"topicKey\":\"io\",\"topicName\":\"\",\"type\":\"essay\",\"typeName\":\"解答题\",\"difficulty\":\"\",\"question\":\"简述抖动现象。\",\"options\":[],\"correctValue\":\"缺页率过高导致反复换页。\",\"correctText\":\"缺页率过高导致反复换页。\",\"explain\":\"解析见教材。\",\"lastWrongValue\":\"\",\"lastWrongText\":\"自评未掌握\",\"wrongCount\":1,\"firstWrongAt\":1766400000456,\"lastWrongAt\":1766400000456}",
		},
	},
	"导入脏条目": {
		log: []string{
			"{\"added\":1,\"merged\":5,\"dropped\":0}",
			"[{\"id\":\"408:os:choose:7\",\"qid\":\"os:choose:7\",\"courseId\":\"408\",\"courseTitle\":\"操作系统\",\"topicKey\":\"proc\",\"topicName\":\"进程管理\",\"type\":\"choose\",\"typeName\":\"单选题\",\"difficulty\":\"中等\",\"question\":\"下列哪项是进程调度单位？\",\"options\":[{\"value\":\"A\",\"text\":\"程序😀\"},{\"value\":\"B\",\"text\":\"线程\"},{\"value\":\"C\",\"text\":\"文件\"},{\"value\":\"D\",\"text\":\"寄存器\"}],\"correctValue\":\"B\",\"correctText\":\"B. 线程\",\"explain\":\"进程是资源分配单位。\",\"lastWrongValue\":\"\",\"lastWrongText\":\"\",\"wrongCount\":9999,\"firstWrongAt\":1766400002456,\"lastWrongAt\":1766400002456}]",
			"{\"added\":0,\"merged\":1,\"dropped\":0}",
			"[{\"id\":\"408:os:choose:7\",\"qid\":\"os:choose:7\",\"courseId\":\"408\",\"courseTitle\":\"操作系统\",\"topicKey\":\"proc\",\"topicName\":\"进程管理\",\"type\":\"choose\",\"typeName\":\"单选题\",\"difficulty\":\"中等\",\"question\":\"下列哪项是进程调度单位？\",\"options\":[{\"value\":\"A\",\"text\":\"程序😀\"},{\"value\":\"B\",\"text\":\"线程\"},{\"value\":\"C\",\"text\":\"文件\"},{\"value\":\"D\",\"text\":\"寄存器\"}],\"correctValue\":\"B\",\"correctText\":\"B. 线程\",\"explain\":\"进程是资源分配单位。\",\"lastWrongValue\":\"A\",\"lastWrongText\":\"A. 程序😀\",\"wrongCount\":9999,\"firstWrongAt\":1766400003456,\"lastWrongAt\":1766400003456}]",
		},
		files: map[string]string{
			"9d1b72d92a594c8cd73c1233fdae72fe.json": "{\n  \"version\": 1,\n  \"username\": \"stu02\",\n  \"updatedAt\": 0,\n  \"entries\": [\n    {\n      \"id\": \"408:os:choose:7\",\n      \"qid\": \"os:choose:7\",\n      \"courseId\": \"408\",\n      \"courseTitle\": \"操作系统\",\n      \"topicKey\": \"proc\",\n      \"topicName\": \"进程管理\",\n      \"type\": \"choose\",\n      \"typeName\": \"单选题\",\n      \"difficulty\": \"中等\",\n      \"question\": \"下列哪项是进程调度单位？\",\n      \"options\": [\n        {\n          \"value\": \"A\",\n          \"text\": \"程序😀\"\n        },\n        {\n          \"value\": \"B\",\n          \"text\": \"线程\"\n        },\n        {\n          \"value\": \"C\",\n          \"text\": \"文件\"\n        },\n        {\n          \"value\": \"D\",\n          \"text\": \"寄存器\"\n        }\n      ],\n      \"correctValue\": \"B\",\n      \"correctText\": \"B. 线程\",\n      \"explain\": \"进程是资源分配单位。\",\n      \"lastWrongValue\": \"A\",\n      \"lastWrongText\": \"A. 程序😀\",\n      \"wrongCount\": 9999,\n      \"firstWrongAt\": 0,\n      \"lastWrongAt\": 0\n    }\n  ]\n}\n",
		},
	},
	"导入条目形状": {
		log: []string{
			"{\"id\":\"408:os:choose:7\",\"qid\":\"os:choose:7\",\"courseId\":\"408\",\"courseTitle\":\"操作系统\",\"topicKey\":\"proc\",\"topicName\":\"进程管理\",\"type\":\"choose\",\"typeName\":\"单选题\",\"difficulty\":\"中等\",\"question\":\"下列哪项是进程调度单位？\",\"options\":[{\"value\":\"A\",\"text\":\"程序😀\"},{\"value\":\"B\",\"text\":\"线程\"},{\"value\":\"C\",\"text\":\"文件\"},{\"value\":\"D\",\"text\":\"寄存器\"}],\"correctValue\":\"B\",\"correctText\":\"B. 线程\",\"explain\":\"进程是资源分配单位。\",\"lastWrongValue\":\"D\",\"lastWrongText\":\"D. 寄存器\",\"wrongCount\":1,\"firstWrongAt\":1766400000456,\"lastWrongAt\":1766400000456}",
			"{\"id\":\"408:os:fill:1\",\"qid\":\"os:fill:1\",\"courseId\":\"408\",\"courseTitle\":\"408\",\"topicKey\":\"mem\",\"topicName\":\"\",\"type\":\"fill\",\"typeName\":\"填空题\",\"difficulty\":\"\",\"question\":\"虚拟页式存储管理中，页面置换算法 FIFO 的全称是____。\",\"options\":[],\"correctValue\":\"先进先出\",\"correctText\":\"先进先出\",\"explain\":\"暂无解析\",\"lastWrongValue\":\"先近后出\",\"lastWrongText\":\"先近后出\",\"wrongCount\":1,\"firstWrongAt\":1766400000456,\"lastWrongAt\":1766400000456}",
			"{\"id\":\"408:os:fill:1\",\"qid\":\"os:fill:1\",\"courseId\":\"408\",\"courseTitle\":\"408\",\"topicKey\":\"mem\",\"topicName\":\"\",\"type\":\"fill\",\"typeName\":\"填空题\",\"difficulty\":\"\",\"question\":\"虚拟页式存储管理中，页面置换算法 FIFO 的全称是____。\",\"options\":[],\"correctValue\":\"先进先出\",\"correctText\":\"先进先出\",\"explain\":\"暂无解析\",\"lastWrongValue\":\"填空\",\"lastWrongText\":\"填空\",\"wrongCount\":1,\"firstWrongAt\":1766400000456,\"lastWrongAt\":1766400000456}",
			"{\"id\":\"408:os:essay:2\",\"qid\":\"os:essay:2\",\"courseId\":\"408\",\"courseTitle\":\"408\",\"topicKey\":\"io\",\"topicName\":\"\",\"type\":\"essay\",\"typeName\":\"解答题\",\"difficulty\":\"\",\"question\":\"简述抖动现象。\",\"options\":[],\"correctValue\":\"\",\"correctText\":\"缺页率过高导致反复换页。\",\"explain\":\"解析见教材。\",\"lastWrongValue\":\"\",\"lastWrongText\":\"自评未掌握\",\"wrongCount\":1,\"firstWrongAt\":1766400000456,\"lastWrongAt\":1766400000456}",
			"{\"id\":\"408:os:essay:2\",\"qid\":\"os:essay:2\",\"courseId\":\"408\",\"courseTitle\":\"408\",\"topicKey\":\"io\",\"topicName\":\"\",\"type\":\"essay\",\"typeName\":\"解答题\",\"difficulty\":\"\",\"question\":\"简述抖动现象。\",\"options\":[],\"correctValue\":\"\",\"correctText\":\"缺页率过高导致反复换页。\",\"explain\":\"解析见教材。\",\"lastWrongValue\":\"\",\"lastWrongText\":\"自评未掌握\",\"wrongCount\":1,\"firstWrongAt\":1766400000456,\"lastWrongAt\":1766400000456}",
			"{\"id\":\"408:os:choose:7\",\"qid\":\"os:choose:7\",\"courseId\":\"408\",\"courseTitle\":\"操作系统\",\"topicKey\":\"proc\",\"topicName\":\"进程管理\",\"type\":\"choose\",\"typeName\":\"单选题\",\"difficulty\":\"中等\",\"question\":\"下列哪项是进程调度单位？\",\"options\":[{\"value\":\"A\",\"text\":\"程序😀\"},{\"value\":\"B\",\"text\":\"线程\"},{\"value\":\"C\",\"text\":\"文件\"},{\"value\":\"D\",\"text\":\"寄存器\"}],\"correctValue\":\"B\",\"correctText\":\"B. 线程\",\"explain\":\"进程是资源分配单位。\",\"lastWrongValue\":\"\",\"lastWrongText\":\"\",\"wrongCount\":1,\"firstWrongAt\":1766400000456,\"lastWrongAt\":1766400000456}",
		},
	},
	"删与清": {
		log: []string{
			"{\"id\":\"408:os:choose:7\",\"qid\":\"os:choose:7\",\"courseId\":\"408\",\"courseTitle\":\"操作系统\",\"topicKey\":\"proc\",\"topicName\":\"进程管理\",\"type\":\"choose\",\"typeName\":\"单选题\",\"difficulty\":\"中等\",\"question\":\"下列哪项是进程调度单位？\",\"options\":[{\"value\":\"A\",\"text\":\"程序😀\"},{\"value\":\"B\",\"text\":\"线程\"},{\"value\":\"C\",\"text\":\"文件\"},{\"value\":\"D\",\"text\":\"寄存器\"}],\"correctValue\":\"B\",\"correctText\":\"B. 线程\",\"explain\":\"进程是资源分配单位。\",\"lastWrongValue\":\"A\",\"lastWrongText\":\"A. 程序😀\",\"wrongCount\":1,\"firstWrongAt\":1766400000456,\"lastWrongAt\":1766400000456}",
			"{\"id\":\"408:os:fill:1\",\"qid\":\"os:fill:1\",\"courseId\":\"408\",\"courseTitle\":\"408\",\"topicKey\":\"mem\",\"topicName\":\"\",\"type\":\"fill\",\"typeName\":\"填空题\",\"difficulty\":\"\",\"question\":\"虚拟页式存储管理中，页面置换算法 FIFO 的全称是____。\",\"options\":[],\"correctValue\":\"先进先出\",\"correctText\":\"先进先出\",\"explain\":\"暂无解析\",\"lastWrongValue\":\"x\",\"lastWrongText\":\"x\",\"wrongCount\":1,\"firstWrongAt\":1766400004456,\"lastWrongAt\":1766400004456}",
			"true",
			"false",
			"1",
			"0",
			"[]",
		},
	},
	"空导入": {
		log: []string{
			"{\"added\":0,\"merged\":0,\"dropped\":0}",
			"[]",
		},
	},
	"合并排序": {
		log: []string{
			"{\"added\":2,\"merged\":0,\"dropped\":2}",
			"{\"added\":1,\"merged\":1,\"dropped\":0}",
			"[{\"id\":\"408:c\",\"qid\":\"408:c\",\"courseId\":\"408\",\"courseTitle\":\"操作系统\",\"topicKey\":\"proc\",\"topicName\":\"进程管理\",\"type\":\"choose\",\"typeName\":\"单选题\",\"difficulty\":\"中等\",\"question\":\"题干\",\"options\":[],\"correctValue\":\"B\",\"correctText\":\"B. 线程\",\"explain\":\"解析\",\"lastWrongValue\":\"A\",\"lastWrongText\":\"A. 程序\",\"wrongCount\":1,\"firstWrongAt\":1766400000456,\"lastWrongAt\":1766400000456},{\"id\":\"408:a\",\"qid\":\"408:a\",\"courseId\":\"408\",\"courseTitle\":\"操作系统\",\"topicKey\":\"proc\",\"topicName\":\"进程管理\",\"type\":\"choose\",\"typeName\":\"单选题\",\"difficulty\":\"中等\",\"question\":\"题干\",\"options\":[],\"correctValue\":\"B\",\"correctText\":\"B. 线程\",\"explain\":\"解析\",\"lastWrongValue\":\"A\",\"lastWrongText\":\"A. 程序\",\"wrongCount\":9,\"firstWrongAt\":1766400000456,\"lastWrongAt\":1766400000456},{\"id\":\"408:b\",\"qid\":\"408:b\",\"courseId\":\"408\",\"courseTitle\":\"操作系统\",\"topicKey\":\"proc\",\"topicName\":\"进程管理\",\"type\":\"choose\",\"typeName\":\"单选题\",\"difficulty\":\"中等\",\"question\":\"题干\",\"options\":[],\"correctValue\":\"B\",\"correctText\":\"B. 线程\",\"explain\":\"解析\",\"lastWrongValue\":\"A\",\"lastWrongText\":\"A. 程序\",\"wrongCount\":5,\"firstWrongAt\":1766400000456,\"lastWrongAt\":1766400000456}]",
		},
		files: map[string]string{
			"9beb3adb5f70a6ade4c7863a49badffa.json": "{\n  \"version\": 1,\n  \"username\": \"stu05\",\n  \"updatedAt\": 0,\n  \"entries\": [\n    {\n      \"id\": \"408:c\",\n      \"qid\": \"408:c\",\n      \"courseId\": \"408\",\n      \"courseTitle\": \"操作系统\",\n      \"topicKey\": \"proc\",\n      \"topicName\": \"进程管理\",\n      \"type\": \"choose\",\n      \"typeName\": \"单选题\",\n      \"difficulty\": \"中等\",\n      \"question\": \"题干\",\n      \"options\": [],\n      \"correctValue\": \"B\",\n      \"correctText\": \"B. 线程\",\n      \"explain\": \"解析\",\n      \"lastWrongValue\": \"A\",\n      \"lastWrongText\": \"A. 程序\",\n      \"wrongCount\": 1,\n      \"firstWrongAt\": 1766400000456,\n      \"lastWrongAt\": 1766400000456\n    },\n    {\n      \"id\": \"408:a\",\n      \"qid\": \"408:a\",\n      \"courseId\": \"408\",\n      \"courseTitle\": \"操作系统\",\n      \"topicKey\": \"proc\",\n      \"topicName\": \"进程管理\",\n      \"type\": \"choose\",\n      \"typeName\": \"单选题\",\n      \"difficulty\": \"中等\",\n      \"question\": \"题干\",\n      \"options\": [],\n      \"correctValue\": \"B\",\n      \"correctText\": \"B. 线程\",\n      \"explain\": \"解析\",\n      \"lastWrongValue\": \"A\",\n      \"lastWrongText\": \"A. 程序\",\n      \"wrongCount\": 9,\n      \"firstWrongAt\": 0,\n      \"lastWrongAt\": 1766399999456\n    },\n    {\n      \"id\": \"408:b\",\n      \"qid\": \"408:b\",\n      \"courseId\": \"408\",\n      \"courseTitle\": \"操作系统\",\n      \"topicKey\": \"proc\",\n      \"topicName\": \"进程管理\",\n      \"type\": \"choose\",\n      \"typeName\": \"单选题\",\n      \"difficulty\": \"中等\",\n      \"question\": \"题干\",\n      \"options\": [],\n      \"correctValue\": \"B\",\n      \"correctText\": \"B. 线程\",\n      \"explain\": \"解析\",\n      \"lastWrongValue\": \"A\",\n      \"lastWrongText\": \"A. 程序\",\n      \"wrongCount\": 5,\n      \"firstWrongAt\": 0,\n      \"lastWrongAt\": 0\n    }\n  ]\n}\n",
		},
	},
	"不是 JSON": {
		log: []string{
			"[]",
		},
		files: map[string]string{
			"66d8deb31503e6995c57320495ce8f30.json": "{ \"entries\": [",
		},
	},
	"标量": {
		log: []string{
			"[]",
		},
		files: map[string]string{
			"66d8deb31503e6995c57320495ce8f30.json": "123",
		},
	},
	"entries 非数组": {
		log: []string{
			"[]",
		},
		files: map[string]string{
			"66d8deb31503e6995c57320495ce8f30.json": "{\"entries\": {\"a\": 1}}",
		},
	},
	"条目缺关键字段": {
		log: []string{
			"[{\"id\":\"a\",\"qid\":\"q\",\"courseId\":\"c\",\"courseTitle\":\"c\",\"topicKey\":\"\",\"topicName\":\"\",\"type\":\"\",\"typeName\":\"\",\"difficulty\":\"\",\"question\":\"\",\"options\":[],\"correctValue\":\"\",\"correctText\":\"\",\"explain\":\"\",\"lastWrongValue\":\"\",\"lastWrongText\":\"\",\"wrongCount\":1,\"firstWrongAt\":1766400000456,\"lastWrongAt\":1766400000456}]",
		},
		files: map[string]string{
			"66d8deb31503e6995c57320495ce8f30.json": "{\"entries\":[null,\"x\",{\"id\":\"a\"},{\"id\":\"a\",\"qid\":\"q\"},{\"id\":\"a\",\"courseId\":\"c\",\"qid\":\"q\"}]}",
		},
	},
	"选项里混脏值": {
		log: []string{
			"[{\"id\":\"a\",\"qid\":\"q\",\"courseId\":\"c\",\"courseTitle\":\"c\",\"topicKey\":\"\",\"topicName\":\"\",\"type\":\"\",\"typeName\":\"\",\"difficulty\":\"\",\"question\":\"\",\"options\":[{\"value\":\"\",\"text\":\"\"},{\"value\":\"ABCD\",\"text\":\"长\"}],\"correctValue\":\"\",\"correctText\":\"\",\"explain\":\"\",\"lastWrongValue\":\"\",\"lastWrongText\":\"\",\"wrongCount\":1,\"firstWrongAt\":1766400000456,\"lastWrongAt\":1766400000456}]",
		},
		files: map[string]string{
			"66d8deb31503e6995c57320495ce8f30.json": "{\"entries\":[{\"id\":\"a\",\"courseId\":\"c\",\"qid\":\"q\",\"options\":[null,[],\"s\",{\"value\":\"ABCDEF\",\"text\":\"长\"},5]}]}",
		},
	},
	"shared": {
		log: []string{
			"{\"id\":\"408:os:choose:7\",\"qid\":\"os:choose:7\",\"courseId\":\"408\",\"courseTitle\":\"操作系统\",\"topicKey\":\"proc\",\"topicName\":\"进程管理\",\"type\":\"choose\",\"typeName\":\"单选题\",\"difficulty\":\"中等\",\"question\":\"下列哪项是进程调度单位？\",\"options\":[{\"value\":\"A\",\"text\":\"程序😀\"},{\"value\":\"B\",\"text\":\"线程\"},{\"value\":\"C\",\"text\":\"文件\"},{\"value\":\"D\",\"text\":\"寄存器\"}],\"correctValue\":\"B\",\"correctText\":\"B. 线程\",\"explain\":\"进程是资源分配单位。\",\"lastWrongValue\":\"A\",\"lastWrongText\":\"A. 程序😀\",\"wrongCount\":1,\"firstWrongAt\":1766400000456,\"lastWrongAt\":1766400000456}",
		},
		files: map[string]string{
			"a4d26868017c0ccffe2efe50944ef421.json": "{\n  \"version\": 1,\n  \"username\": \"shared\",\n  \"updatedAt\": 1766400000456,\n  \"entries\": [\n    {\n      \"id\": \"408:os:choose:7\",\n      \"qid\": \"os:choose:7\",\n      \"courseId\": \"408\",\n      \"courseTitle\": \"操作系统\",\n      \"topicKey\": \"proc\",\n      \"topicName\": \"进程管理\",\n      \"type\": \"choose\",\n      \"typeName\": \"单选题\",\n      \"difficulty\": \"中等\",\n      \"question\": \"下列哪项是进程调度单位？\",\n      \"options\": [\n        {\n          \"value\": \"A\",\n          \"text\": \"程序😀\"\n        },\n        {\n          \"value\": \"B\",\n          \"text\": \"线程\"\n        },\n        {\n          \"value\": \"C\",\n          \"text\": \"文件\"\n        },\n        {\n          \"value\": \"D\",\n          \"text\": \"寄存器\"\n        }\n      ],\n      \"correctValue\": \"B\",\n      \"correctText\": \"B. 线程\",\n      \"explain\": \"进程是资源分配单位。\",\n      \"lastWrongValue\": \"A\",\n      \"lastWrongText\": \"A. 程序😀\",\n      \"wrongCount\": 1,\n      \"firstWrongAt\": 1766400000456,\n      \"lastWrongAt\": 1766400000456\n    }\n  ]\n}\n",
		},
	},
	"sanitize": {
		log: []string{
			"null",
			"null",
			"null",
			"null",
			"null",
			"{\"id\":\"i\",\"qid\":\"q\",\"courseId\":\"c\",\"courseTitle\":\"c\",\"topicKey\":\"\",\"topicName\":\"\",\"type\":\"\",\"typeName\":\"\",\"difficulty\":\"\",\"question\":\"\",\"options\":[],\"correctValue\":\"\",\"correctText\":\"\",\"explain\":\"\",\"lastWrongValue\":\"\",\"lastWrongText\":\"\",\"wrongCount\":1,\"firstWrongAt\":1766400000456,\"lastWrongAt\":1766400000456}",
			"{\"id\":\"IIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIII\",\"qid\":\"QQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQ\",\"courseId\":\"CCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCC\",\"courseTitle\":\"CCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCC\",\"topicKey\":\"\",\"topicName\":\"\",\"type\":\"\",\"typeName\":\"\",\"difficulty\":\"\",\"question\":\"\",\"options\":[],\"correctValue\":\"\",\"correctText\":\"\",\"explain\":\"\",\"lastWrongValue\":\"\",\"lastWrongText\":\"\",\"wrongCount\":1,\"firstWrongAt\":1766400000456,\"lastWrongAt\":1766400000456}",
			"{\"id\":\"i\",\"qid\":\"q\",\"courseId\":\"c\",\"courseTitle\":\"c\",\"topicKey\":\"\",\"topicName\":\"\",\"type\":\"\",\"typeName\":\"\",\"difficulty\":\"\",\"question\":\"\",\"options\":[],\"correctValue\":\"\",\"correctText\":\"\",\"explain\":\"\",\"lastWrongValue\":\"\",\"lastWrongText\":\"\",\"wrongCount\":1,\"firstWrongAt\":1766400000456,\"lastWrongAt\":1766400000456}",
			"{\"id\":\"i\",\"qid\":\"q\",\"courseId\":\"c\",\"courseTitle\":\"c\",\"topicKey\":\"\",\"topicName\":\"\",\"type\":\"\",\"typeName\":\"\",\"difficulty\":\"\",\"question\":\"\",\"options\":[],\"correctValue\":\"\",\"correctText\":\"\",\"explain\":\"\",\"lastWrongValue\":\"\",\"lastWrongText\":\"\",\"wrongCount\":1,\"firstWrongAt\":1766400000456,\"lastWrongAt\":1766400000456}",
			"{\"id\":\"i\",\"qid\":\"q\",\"courseId\":\"c\",\"courseTitle\":\"c\",\"topicKey\":\"\",\"topicName\":\"\",\"type\":\"\",\"typeName\":\"\",\"difficulty\":\"\",\"question\":\"\",\"options\":[],\"correctValue\":\"\",\"correctText\":\"\",\"explain\":\"\",\"lastWrongValue\":\"\",\"lastWrongText\":\"\",\"wrongCount\":1,\"firstWrongAt\":1766400000456,\"lastWrongAt\":1766400000456}",
			"{\"id\":\"i\",\"qid\":\"q\",\"courseId\":\"c\",\"courseTitle\":\"c\",\"topicKey\":\"\",\"topicName\":\"\",\"type\":\"\",\"typeName\":\"\",\"difficulty\":\"\",\"question\":\"\",\"options\":[],\"correctValue\":\"\",\"correctText\":\"\",\"explain\":\"\",\"lastWrongValue\":\"\",\"lastWrongText\":\"\",\"wrongCount\":1,\"firstWrongAt\":1766400000456,\"lastWrongAt\":1766400000456}",
			"{\"id\":\"i\",\"qid\":\"q\",\"courseId\":\"c\",\"courseTitle\":\"c\",\"topicKey\":\"\",\"topicName\":\"\",\"type\":\"\",\"typeName\":\"\",\"difficulty\":\"\",\"question\":\"\",\"options\":[],\"correctValue\":\"\",\"correctText\":\"\",\"explain\":\"\",\"lastWrongValue\":\"答案\",\"lastWrongText\":\"\",\"wrongCount\":1,\"firstWrongAt\":1766400000456,\"lastWrongAt\":1766400000456}",
			"{\"id\":\"i\",\"qid\":\"q\",\"courseId\":\"c\",\"courseTitle\":\"c\",\"topicKey\":\"\",\"topicName\":\"\",\"type\":\"\",\"typeName\":\"\",\"difficulty\":\"\",\"question\":\"\",\"options\":[],\"correctValue\":\"\",\"correctText\":\"\",\"explain\":\"\",\"lastWrongValue\":\"\",\"lastWrongText\":\"  展示文本  \",\"wrongCount\":1,\"firstWrongAt\":1766400000456,\"lastWrongAt\":1766400000456}",
			"{\"id\":\"i\",\"qid\":\"q\",\"courseId\":\"c\",\"courseTitle\":\"c\",\"topicKey\":\"\",\"topicName\":\"\",\"type\":\"\",\"typeName\":\"\",\"difficulty\":\"\",\"question\":\"题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题题\",\"options\":[],\"correctValue\":\"\",\"correctText\":\"\",\"explain\":\"\",\"lastWrongValue\":\"\",\"lastWrongText\":\"\",\"wrongCount\":1,\"firstWrongAt\":1766400000456,\"lastWrongAt\":1766400000456}",
			"{\"id\":\"i\",\"qid\":\"q\",\"courseId\":\"c\",\"courseTitle\":\"\",\"topicKey\":\"\",\"topicName\":\"\",\"type\":\"\",\"typeName\":\"\",\"difficulty\":\"\",\"question\":\"\",\"options\":[],\"correctValue\":\"\",\"correctText\":\"\",\"explain\":\"\",\"lastWrongValue\":\"\",\"lastWrongText\":\"\",\"wrongCount\":1,\"firstWrongAt\":1766400000456,\"lastWrongAt\":1766400000456}",
			"{\"id\":\"i\",\"qid\":\"q\",\"courseId\":\"c\",\"courseTitle\":\"c\",\"topicKey\":\"\",\"topicName\":\"\",\"type\":\"\",\"typeName\":\"\",\"difficulty\":\"\",\"question\":\"\",\"options\":[],\"correctValue\":\"\",\"correctText\":\"\",\"explain\":\"\",\"lastWrongValue\":\"\",\"lastWrongText\":\"😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀😀\",\"wrongCount\":1,\"firstWrongAt\":1766400000456,\"lastWrongAt\":1766400000456}",
		},
	},
}
