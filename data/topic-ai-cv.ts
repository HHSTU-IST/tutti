// 图像处理课程（纯数据题库）。
// 正文是严格 JSON：逐题单行只是排版，scripts/topic-bank.test.ts 会逐题校验内容与 require 结果一致。
module.exports = {
  "_config": { "title": "图像处理课程", "topicOrder": ["base", "image", "color", "filter", "edge", "feature", "geometry", "deep", "eval", "pixel", "threshold", "morph", "contour", "segment", "template", "mlbase", "linear", "optim", "knn", "svm", "cluster", "reduce", "tree", "bayes", "face", "tracking"], "topicNameMap": { "base": "基础概念", "image": "图像表示", "color": "颜色空间", "filter": "滤波卷积", "edge": "边缘与形态学", "feature": "特征与匹配", "geometry": "几何变换", "deep": "深度视觉", "eval": "评价指标", "combined": "综合题", "pixel": "像素运算", "threshold": "阈值处理", "morph": "形态学进阶", "contour": "轮廓提取", "segment": "图像分割", "template": "模板匹配", "mlbase": "机器学习基础", "linear": "线性模型", "optim": "优化与正则化", "knn": "K近邻", "svm": "支持向量机", "cluster": "聚类", "reduce": "降维", "tree": "树与集成", "bayes": "概率模型", "face": "人脸检测与识别", "tracking": "目标跟踪与卡尔曼" } },
  "base": {
    "single": [
      { "question": "计算机视觉的核心目标是什么？", "difficulty": "易", "options": ["让计算机理解图像和视频", "只压缩文件大小", "只生成随机图案", "只提高网络速度"], "answer": 0, "explain": "计算机视觉关注从视觉数据中获取和理解信息。" },
      { "question": "下列哪一项是计算机视觉的典型任务？", "difficulty": "易", "options": ["目标检测", "数据库索引", "操作系统调度", "编译优化"], "answer": 0, "explain": "目标检测是视觉中的经典任务。" },
      { "question": "图像分类任务通常输出什么？", "difficulty": "易", "options": ["整张图像的类别", "每个像素的坐标", "相机焦距", "网络带宽"], "answer": 0, "explain": "分类判断整张图像属于哪一类。" },
      { "question": "目标检测相比图像分类多了哪类输出？", "difficulty": "易", "options": ["目标位置", "文件路径", "音频波形", "程序变量名"], "answer": 0, "explain": "检测需要输出类别和位置框。" },
      { "question": "图像分割任务更关注什么？", "difficulty": "易", "options": ["像素级或区域级类别", "CPU 主频", "键盘输入速度", "文件扩展名"], "answer": 0, "explain": "分割通常给像素或区域分配标签。" },
      { "question": "传统计算机视觉方法通常更依赖什么？", "difficulty": "中", "options": ["人工设计特征", "随机删除图像", "只用文本规则", "不需要任何数据"], "answer": 0, "explain": "传统方法常依赖 HOG 等人工设计的特征。" },
      { "question": "深度学习视觉方法相比传统方法的主要优势之一是？", "difficulty": "中", "options": ["能自动学习多层特征", "完全不需要训练数据", "只能处理黑白图", "不需要计算资源"], "answer": 0, "explain": "CNN 等模型可从数据中学习层级特征。" },
      { "question": "下列哪项不是常见的视觉数据？", "difficulty": "易", "options": ["图像", "视频", "视频帧", "源代码语法树"], "answer": 3, "explain": "图像、视频及视频帧都是视觉数据；源代码语法树不是。" }
    ],
    "judge": [
      { "question": "计算机视觉只研究灰度图，不研究彩色图。", "difficulty": "易", "answer": false, "explain": "视觉研究灰度图、彩色图、视频等多种数据。" },
      { "question": "目标检测需要判断图像中目标的位置。", "difficulty": "易", "answer": true, "explain": "检测输出类别和边界框。" },
      { "question": "图像分类通常不需要输出目标框。", "difficulty": "易", "answer": true, "explain": "分类只输出整体类别。" },
      { "question": "图像分割可以得到更细粒度的空间结果。", "difficulty": "中", "answer": true, "explain": "分割通常达到像素级或区域级。" },
      { "question": "计算机视觉应用包括人脸识别、车道线检测和医学图像处理。", "difficulty": "易", "answer": true, "explain": "这些在课程中分别对应人脸识别、车道线检测和医学图像处理等内容。" },
      { "question": "深度学习出现后，所有传统视觉方法都完全没有价值。", "difficulty": "中", "answer": false, "explain": "传统方法仍常作为基线或预处理步骤，如 Haar/HOG 级联、dlib 关键点等。" }
    ],
    "fill": [
      { "question": "计算机视觉的输入通常是图像或______。", "difficulty": "易", "answer": "视频", "explain": "视频是连续图像序列。" },
      { "question": "目标检测通常输出目标类别和______。", "difficulty": "易", "answer": "位置", "explain": "位置常用边界框表示。" },
      { "question": "图像分割常把类别标签分配到像素或______。", "difficulty": "中", "answer": "区域", "explain": "语义分割和实例分割都关注空间区域。" }
    ]
  },
  "image": {
    "single": [
      { "question": "数字图像最基本的组成单元是什么？", "difficulty": "易", "options": ["像素", "句子", "函数", "数据库表"], "answer": 0, "explain": "像素是数字图像最小的处理单位，二值图、灰度图和彩色图都由像素组成。" },
      { "question": "一幅 640×480 图像共有多少个像素？", "difficulty": "易", "options": ["307200", "1120", "160000", "480"], "answer": 0, "explain": "像素数为 640×480=307200。" },
      { "question": "8 位灰度图中单个像素通常有多少种取值？", "difficulty": "易", "options": ["2", "16", "256", "1024"], "answer": 2, "explain": "8 位可表示 2^8=256 个灰度级。" },
      { "question": "图像直方图主要描述什么？", "difficulty": "易", "options": ["灰度或颜色值分布", "相机品牌", "文件创建时间", "网络延迟"], "answer": 0, "explain": "直方图统计像素值出现频数。" },
      { "question": "OpenCV 读取彩色图像后，数组 shape 通常是？", "difficulty": "易", "options": ["(高, 宽, 3)", "(宽, 高, 3)", "(3, 高, 宽)", "(高, 宽)"], "answer": 0, "explain": "灰度图通常是 (高, 宽)，彩色图是 (高, 宽, 通道数)。" },
      { "question": "OpenCV 读取彩色图像时默认的通道顺序是？", "difficulty": "易", "options": ["BGR", "RGB", "HSV", "GRAY"], "answer": 0, "explain": "OpenCV 使用 BGR 而非 RGB 作为默认通道顺序，并支持 BGRA。" },
      { "question": "在 OpenCV 中访问坐标 (x, y) 处的像素，正确写法是？", "difficulty": "中", "options": ["img[y, x]", "img[x, y]", "img(x, y)", "img{x, y}"], "answer": 0, "explain": "OpenCV / NumPy 使用 img[行, 列]，也就是 img[y, x]。" },
      { "question": "图像直方图归一化常见目的是什么？", "difficulty": "中", "options": ["调节对比度，使像素值分布到 0~255", "删除所有颜色", "改变图像语义类别", "保证图像不含噪声"], "answer": 0, "explain": "normalize() 默认 NORM_MINMAX，可把像素分布调整到 0~255 范围以调节对比度。" }
    ],
    "judge": [
      { "question": "OpenCV 中灰度图的 shape 是 (高, 宽)，彩色图的 shape 是 (高, 宽, 通道数)。", "difficulty": "易", "answer": true, "explain": "灰度图为二维数组，彩色图多一个通道维。" },
      { "question": "8 位灰度图的像素值通常在 0 到 255 之间。", "difficulty": "易", "answer": true, "explain": "8 位灰度有 256 个等级。" },
      { "question": "直方图能直接表示像素的空间位置关系。", "difficulty": "中", "answer": false, "explain": "普通直方图统计频数，丢失空间布局。" },
      { "question": "图像噪声可能影响边缘检测和识别效果。", "difficulty": "易", "answer": true, "explain": "噪声会干扰局部灰度变化和特征提取。" },
      { "question": "灰度图每个像素通常只保存一个亮度值。", "difficulty": "易", "answer": true, "explain": "灰度图没有独立的 RGB 三通道。" },
      { "question": "使用切片截取 ROI 得到的是原数组的局部视图，修改 ROI 会同步反映到原图。", "difficulty": "中", "answer": true, "explain": "切片是视图不是副本，需要独立副本时必须 .copy()。" }
    ],
    "fill": [
      { "question": "8 位灰度图通常有______个灰度级。", "difficulty": "易", "answer": "256", "explain": "2 的 8 次方等于 256。" },
      { "question": "图像宽为 100、高为 50，则总像素数为______。", "difficulty": "易", "answer": "5000", "explain": "总像素数为宽乘高。" },
      { "question": "普通图像直方图统计的是像素值出现的______。", "difficulty": "易", "answer": "频数", "explain": "也可归一化为概率分布。" }
    ]
  },
  "color": {
    "single": [
      { "question": "RGB 图像通常包含哪三个通道？", "difficulty": "易", "options": ["红绿蓝", "黑白灰", "高宽深", "明暗边"], "answer": 0, "explain": "RGB 分别表示 Red、Green、Blue。" },
      { "question": "HSV 中 H 表示什么？", "difficulty": "易", "options": ["色调", "高度", "热度", "直方图"], "answer": 0, "explain": "H 是 Hue，表示色调。" },
      { "question": "HSV 中 S 表示什么？", "difficulty": "易", "options": ["饱和度", "尺度", "速度", "采样率"], "answer": 0, "explain": "S 是 Saturation，表示饱和度。" },
      { "question": "HSV 中 V 表示什么？", "difficulty": "易", "options": ["明度", "体积", "向量", "方差"], "answer": 0, "explain": "V 是 Value，表示明度。" },
      { "question": "在颜色分割中，HSV 相比 RGB 的常见优势是？", "difficulty": "中", "options": ["把色调、饱和度和明度分开，便于用颜色范围做掩模", "完全不受光照影响", "只能表示灰度", "不需要阈值"], "answer": 0, "explain": "BGR 转 HSV 后用 inRange 卡住颜色范围即可得到掩模；HSV 也是面向用户的颜色模型。" },
      { "question": "把彩色图转换成灰度图通常会损失什么信息？", "difficulty": "易", "options": ["颜色信息", "图像宽度", "像素数量", "文件路径"], "answer": 0, "explain": "灰度图保留亮度，丢失独立颜色通道。" },
      { "question": "CMYK 色彩空间主要应用于哪个领域？", "difficulty": "易", "options": ["印刷工业", "视频编码", "医学影像", "音频处理"], "answer": 0, "explain": "CMYK 基于减色混色原理，主要用于印刷工业，K 表示黑色油墨。" },
      { "question": "HSV 模型中色相 H 通常用什么范围表示？", "difficulty": "中", "options": ["0~360 度", "0~1", "0~255", "-1~1"], "answer": 0, "explain": "色相代表颜色本身，用 0~360 度表示：红色 0°、绿色 120°、蓝色 240°。OpenCV 8 位图中 H 取 0~179（角度的一半）。" }
    ],
    "judge": [
      { "question": "RGB 的三个通道分别是红、绿、蓝。", "difficulty": "易", "answer": true, "explain": "RGB 是最常见颜色空间之一。" },
      { "question": "HSV 的 H 通道表示图像高度。", "difficulty": "易", "answer": false, "explain": "H 表示 Hue，即色调。" },
      { "question": "灰度图不能保留完整颜色信息。", "difficulty": "易", "answer": true, "explain": "灰度图通常只保留亮度。" },
      { "question": "不同颜色空间适合不同视觉任务。", "difficulty": "易", "answer": true, "explain": "例如 HSV 适合颜色阈值分割，OpenCV 默认使用 BGR，CMYK 面向印刷。" },
      { "question": "颜色直方图完全不受光照变化影响。", "difficulty": "中", "answer": false, "explain": "光照变化会影响颜色分布。" },
      { "question": "CMYK 中的 K 表示黑色油墨。", "difficulty": "易", "answer": true, "explain": "CMYK 中青、品红、黄三色混合难以得到纯黑，因此引入黑色油墨 K。" }
    ],
    "fill": [
      { "question": "RGB 中 B 表示______。", "difficulty": "易", "answer": "蓝色", "explain": "B 是 Blue。" },
      { "question": "HSV 中用于表示色调的是______通道。", "difficulty": "易", "answer": "H", "explain": "H 是 Hue。" },
      { "question": "把 RGB 转成灰度通常会丢失______信息。", "difficulty": "易", "answer": "颜色", "explain": "灰度图只保留亮度或强度。" }
    ]
  },
  "filter": {
    "single": [
      { "question": "图像卷积操作的核心是什么？", "difficulty": "易", "options": ["卷积核滑动加权求和", "随机改变文件名", "删除所有像素", "只统计图像大小"], "answer": 0, "explain": "卷积用局部窗口和卷积核计算新像素值。" },
      { "question": "均值滤波的主要作用是什么？", "difficulty": "易", "options": ["平滑图像", "增强所有边缘", "估计相机位姿", "输出目标类别"], "answer": 0, "explain": "均值滤波用邻域平均降低噪声。" },
      { "question": "中值滤波特别适合处理哪类噪声？", "difficulty": "中", "options": ["椒盐噪声", "语义噪声", "类别不平衡", "网络丢包"], "answer": 0, "explain": "中值滤波能有效抑制孤立亮暗点。" },
      { "question": "高斯滤波中的权重分布通常由什么决定？", "difficulty": "中", "options": ["高斯函数", "随机函数", "字符串长度", "文件格式"], "answer": 0, "explain": "离中心越近权重通常越大。" },
      { "question": "卷积核尺寸变大通常会带来什么影响？", "difficulty": "中", "options": ["感受野增大，计算量增加", "像素数量必定减少为 0", "颜色通道自动消失", "模型不再需要训练"], "answer": 0, "explain": "大核覆盖更大邻域，也需要更多计算。" },
      { "question": "图像锐化滤波主要增强什么？", "difficulty": "易", "options": ["边缘与细节", "文件压缩率", "相机品牌", "键盘输入"], "answer": 0, "explain": "filter2D 用自定义卷积核可以做锐化、边缘增强和浮雕等效果。" },
      { "question": "卷积中的 padding 主要影响什么？", "difficulty": "中", "options": ["输出特征图尺寸", "样本标签名称", "显示器亮度", "训练集类别数"], "answer": 0, "explain": "填充会影响边界处计算和输出大小。" },
      { "question": "低通滤波通常保留图像中的什么成分？", "difficulty": "中", "options": ["低频平滑成分", "全部高频噪声", "目标类别编号", "图像文件名"], "answer": 0, "explain": "低通滤波抑制高频，保留平滑变化。" }
    ],
    "judge": [
      { "question": "均值滤波可能导致图像边缘变模糊。", "difficulty": "易", "answer": true, "explain": "平滑会削弱边缘细节。" },
      { "question": "中值滤波对椒盐噪声通常比较有效。", "difficulty": "易", "answer": true, "explain": "中位数能去除孤立极端值。" },
      { "question": "卷积核只能是 1×1 大小。", "difficulty": "易", "answer": false, "explain": "常见卷积核包括 3×3、5×5 等。" },
      { "question": "高斯滤波是一种常见平滑滤波。", "difficulty": "易", "answer": true, "explain": "常用于去噪和预处理。" },
      { "question": "卷积操作完全不使用邻域信息。", "difficulty": "易", "answer": false, "explain": "卷积正是利用局部邻域。" },
      { "question": "filter2D 使用自定义卷积核可以实现锐化、边缘增强和浮雕等效果。", "difficulty": "中", "answer": true, "explain": "自定义卷积核不仅能平滑，也可做锐化、边缘增强和浮雕。" }
    ],
    "fill": [
      { "question": "卷积操作用小矩阵在图像上滑动，这个小矩阵称为______。", "difficulty": "易", "answer": "卷积核", "explain": "也可称滤波器或 kernel。" },
      { "question": "中值滤波常用于去除______噪声。", "difficulty": "易", "answer": "椒盐", "explain": "椒盐噪声表现为孤立黑白点。" },
      { "question": "低通滤波通常会使图像更______。", "difficulty": "易", "answer": "平滑", "explain": "低通抑制高频细节和噪声。" }
    ]
  },
  "edge": {
    "single": [
      { "question": "边缘通常对应图像中什么发生明显变化的位置？", "difficulty": "易", "options": ["灰度", "文件名称", "存储路径", "相机序列号"], "answer": 0, "explain": "边缘是灰度发生突变的位置，如物体轮廓、纹理边界、阴影交界线。" },
      { "question": "Sobel 算子主要用于估计什么？", "difficulty": "易", "options": ["图像梯度", "图像压缩率", "网络协议", "文件权限"], "answer": 0, "explain": "Sobel 用差分近似梯度。" },
      { "question": "Canny 边缘检测第一步通常是什么？", "difficulty": "中", "options": ["高斯平滑去噪", "随机打乱像素", "直接输出类别", "删除图像边界"], "answer": 0, "explain": "Canny 先平滑，降低噪声干扰。" },
      { "question": "非极大值抑制在 Canny 中的作用是？", "difficulty": "中", "options": ["细化边缘", "增加图像亮度", "生成颜色直方图", "计算训练损失"], "answer": 0, "explain": "它保留梯度方向上的局部极大响应。" },
      { "question": "二值形态学中的腐蚀操作通常会使前景区域怎样变化？", "difficulty": "易", "options": ["收缩", "扩张", "旋转", "变成彩色"], "answer": 0, "explain": "腐蚀会缩小前景。" },
      { "question": "二值形态学中的膨胀操作通常会使前景区域怎样变化？", "difficulty": "易", "options": ["扩张", "收缩", "随机消失", "变为灰度"], "answer": 0, "explain": "膨胀会扩大前景。" },
      { "question": "开运算的操作顺序是什么？", "difficulty": "中", "options": ["先腐蚀后膨胀", "先膨胀后腐蚀", "先旋转后缩放", "先分类后检测"], "answer": 0, "explain": "开运算常用于去除小前景噪声。" },
      { "question": "闭运算的操作顺序是什么？", "difficulty": "中", "options": ["先膨胀后腐蚀", "先腐蚀后膨胀", "先二值化后彩色化", "先检测后训练"], "answer": 0, "explain": "闭运算常用于填补小空洞。" }
    ],
    "judge": [
      { "question": "边缘检测对噪声完全不敏感。", "difficulty": "中", "answer": false, "explain": "噪声也会造成局部突变，干扰边缘。" },
      { "question": "Sobel 算子可以用于计算图像梯度近似。", "difficulty": "易", "answer": true, "explain": "Sobel 是常见一阶梯度算子。" },
      { "question": "Canny 边缘检测通常包含双阈值连接。", "difficulty": "中", "answer": true, "explain": "双阈值用于连接强弱边缘。" },
      { "question": "腐蚀操作会扩张二值图像前景。", "difficulty": "易", "answer": false, "explain": "腐蚀会收缩前景。" },
      { "question": "膨胀操作可以填补一些小空洞或连接断裂区域。", "difficulty": "中", "answer": true, "explain": "膨胀会扩大前景区域。" },
      { "question": "开运算等于先膨胀后腐蚀。", "difficulty": "中", "answer": false, "explain": "开运算是先腐蚀后膨胀。" }
    ],
    "fill": [
      { "question": "Sobel 算子常用于估计图像______。", "difficulty": "易", "answer": "梯度", "explain": "梯度反映局部变化方向和强度。" },
      { "question": "形态学开运算是先腐蚀后______。", "difficulty": "易", "answer": "膨胀", "explain": "开运算常去除小前景噪声。" },
      { "question": "形态学闭运算是先膨胀后______。", "difficulty": "易", "answer": "腐蚀", "explain": "闭运算常填补小孔洞。" }
    ]
  },
  "feature": {
    "single": [
      { "question": "角点的典型特点是什么？", "difficulty": "中", "options": ["局部两个方向灰度变化都明显", "整幅图完全均匀", "只存在单一颜色", "没有任何纹理"], "answer": 0, "explain": "角点在多个方向上都有明显变化，便于定位。" },
      { "question": "局部特征描述子的主要作用是什么？", "difficulty": "中", "options": ["描述关键点附近的局部模式", "改变图像文件扩展名", "生成随机标签", "删除所有背景"], "answer": 0, "explain": "描述子用于比较和匹配局部区域。" },
      { "question": "SIFT 特征的优势通常包括什么？", "difficulty": "中", "options": ["尺度和旋转鲁棒性较强", "只能处理纯黑图", "不需要提取关键点", "完全不受遮挡影响"], "answer": 0, "explain": "SIFT 设计上考虑尺度和方向。" },
      { "question": "ORB 特征常见优势是什么？", "difficulty": "中", "options": ["速度快，适合实时应用", "只能用于医学图像", "必须使用 GPU", "不能做匹配"], "answer": 0, "explain": "ORB 是快速二进制特征。" },
      { "question": "特征匹配中常用描述子之间的什么来判断相似？", "difficulty": "易", "options": ["距离", "文件大小", "创建时间", "图像标题"], "answer": 0, "explain": "常用欧氏距离或汉明距离。" },
      { "question": "RANSAC 在特征匹配后常用于什么？", "difficulty": "中", "options": ["剔除错误匹配并估计模型", "提高显示器亮度", "生成更多颜色通道", "压缩源代码"], "answer": 0, "explain": "RANSAC 可在含错误匹配时鲁棒估计几何模型，如单应矩阵。" },
      { "question": "二进制描述子常用哪种距离进行匹配？", "difficulty": "中", "options": ["汉明距离", "曼哈顿城区面积", "文件路径距离", "训练轮数差"], "answer": 0, "explain": "ORB 等二进制描述子常用汉明距离。" },
      { "question": "HOG 特征主要刻画图像的什么？", "difficulty": "中", "options": ["局部梯度方向的分布，刻画形状与轮廓", "相机电池容量", "网页结构", "数据库主键"], "answer": 0, "explain": "HOG 统计局部梯度方向分布，常用于形状描述与行人检测。" }
    ],
    "judge": [
      { "question": "角点通常比大面积平坦区域更适合做特征匹配。", "difficulty": "中", "answer": true, "explain": "角点更容易被稳定定位和区分。" },
      { "question": "描述子越相似，两个关键点越可能对应同一物理点。", "difficulty": "中", "answer": true, "explain": "匹配通常基于描述子相似度。" },
      { "question": "SIFT 通过识别对尺度和旋转不变的关键点来工作。", "difficulty": "中", "answer": true, "explain": "SIFT 同时具备关键点检测和描述子构造能力，描述子为浮点向量；对仿射失真只是中等程度鲁棒，并非完全不变。" },
      { "question": "ORB 是一种常见快速局部特征。", "difficulty": "易", "answer": true, "explain": "ORB 适合实时或资源受限场景。" },
      { "question": "RANSAC 可以帮助减少错误匹配对几何估计的影响。", "difficulty": "难", "answer": true, "explain": "RANSAC 通过随机采样寻找内点一致模型。" },
      { "question": "所有局部特征都只能用于分类，不能用于拼接。", "difficulty": "中", "answer": false, "explain": "局部特征常用于图像拼接、定位和三维重建。" }
    ],
    "fill": [
      { "question": "ORB 等二进制描述子常用______距离进行匹配。", "difficulty": "中", "answer": "汉明", "explain": "汉明距离统计二进制位不同的数量。" },
      { "question": "RANSAC 每次随机抽样拟合模型，并统计______数量来选出最优模型。", "difficulty": "中", "answer": "内点", "explain": "迭代取内点最多的一组，重投影误差小于阈值的点记为内点。" },
      { "question": "SIFT 的中文常译为尺度不变______变换。", "difficulty": "中", "answer": "特征", "explain": "SIFT 是 Scale-Invariant Feature Transform。" }
    ]
  },
  "geometry": {
    "single": [
      { "question": "平移变换主要改变图像中物体的什么？", "difficulty": "易", "options": ["位置", "类别", "颜色空间定义", "文件权限"], "answer": 0, "explain": "平移会改变坐标位置。" },
      { "question": "仿射变换可以保持什么性质？", "difficulty": "中", "options": ["平行线仍平行", "所有角度完全不变", "所有长度完全不变", "像素值不可能变化"], "answer": 0, "explain": "仿射变换保持直线和平行性。" },
      { "question": "透视变换相比仿射变换更能描述什么现象？", "difficulty": "中", "options": ["近大远小", "文件重命名", "亮度归一化", "通道交换"], "answer": 0, "explain": "透视投影会产生近大远小。" },
      { "question": "单应矩阵常用于描述什么关系？", "difficulty": "难", "options": ["同一平面在两幅图像之间的投影关系", "音频和文本之间的关系", "数据库表之间的关系", "CPU 和内存之间的关系"], "answer": 0, "explain": "平面场景或纯旋转相机常可用单应矩阵。" },
      { "question": "OpenCV 中仿射变换由几对对应点确定？", "difficulty": "易", "options": ["3 对", "2 对", "4 对", "6 对"], "answer": 0, "explain": "getAffineTransform 根据 3 对对应点求解仿射矩阵。" },
      { "question": "透视变换矩阵的维度通常是？", "difficulty": "易", "options": ["3×3", "2×3", "2×2", "4×4"], "answer": 0, "explain": "仿射矩阵 M 是 2×3（warpAffine 用），透视矩阵是 3×3（warpPerspective 用）。" },
      { "question": "OpenCV 中把倾斜文档拉正常用的透视变换函数是？", "difficulty": "易", "options": ["cv2.warpPerspective", "cv2.GaussianBlur", "cv2.Canny", "cv2.threshold"], "answer": 0, "explain": "warpPerspective 按 3×3 透视矩阵把倾斜的平面目标拉正。" },
      { "question": "cv2.remap 常采用哪种映射思路来减少空洞？", "difficulty": "中", "options": ["逆向映射：问目标图像素从原图哪里取值", "正向映射：只问原图像素去哪里", "随机映射", "只复制边缘像素"], "answer": 0, "explain": "OpenCV 更常使用逆向映射，便于配合插值生成连续图像。" }
    ],
    "judge": [
      { "question": "仿射变换可以保持直线仍为直线。", "difficulty": "中", "answer": true, "explain": "仿射变换保持共线性。" },
      { "question": "透视投影中远处物体通常成像更小。", "difficulty": "易", "answer": true, "explain": "这就是近大远小。" },
      { "question": "仿射变换由 3 对对应点确定，透视变换由 4 对对应点确定。", "difficulty": "中", "answer": true, "explain": "getAffineTransform 用 3 对点，getPerspectiveTransform 用 4 对点。" },
      { "question": "单应矩阵适用于任意非刚体三维变形场景。", "difficulty": "难", "answer": false, "explain": "单应矩阵主要适合平面或特定相机运动条件。" },
      { "question": "透视变换保持直线，但通常不再保持平行性。", "difficulty": "中", "answer": true, "explain": "透视下远处的平行线可能在图像中汇聚。" },
      { "question": "单应矩阵 H 可以通过 cv2.findHomography 配合 RANSAC 鲁棒估计。", "difficulty": "中", "answer": true, "explain": "RANSAC 每次随机抽 4 对点求 H，统计内点，迭代取内点最多的一组。" }
    ],
    "fill": [
      { "question": "OpenCV 中按映射表重建图像、实现逆向映射的函数是 cv2.______。", "difficulty": "中", "answer": "remap", "explain": "remap 根据 map1、map2 查找目标像素在原图中的位置。" },
      { "question": "透视变换由______对对应点确定。", "difficulty": "易", "answer": "4", "explain": "仿射由 3 对点确定，透视由 4 对点确定。" },
      { "question": "描述同一平面两视图投影关系的 3×3 矩阵称为______矩阵。", "difficulty": "难", "answer": "单应", "explain": "单应矩阵也称 Homography。" }
    ]
  },
  "deep": {
    "single": [
      { "question": "CNN 中卷积层的主要作用是什么？", "difficulty": "易", "options": ["提取局部特征", "管理文件系统", "编译源代码", "发送网络请求"], "answer": 0, "explain": "卷积层通过局部连接和权重共享提取特征。" },
      { "question": "池化层的常见作用是什么？", "difficulty": "易", "options": ["降低特征图尺寸", "增大特征图尺寸", "改变标签语义", "删除训练集"], "answer": 0, "explain": "池化可减少空间尺寸和计算量。" },
      { "question": "卷积神经网络中的权重共享带来什么好处？", "difficulty": "中", "options": ["减少参数量", "增加文件大小", "必须手写所有特征", "让图像无法训练"], "answer": 0, "explain": "同一卷积核在不同位置复用参数。" },
      { "question": "ReLU 激活函数的常见形式是？", "difficulty": "中", "options": ["max(0, x)", "x^3+1", "只输出 -1", "随机输出字符串"], "answer": 0, "explain": "ReLU 保留正值，把负值置 0。" },
      { "question": "深度学习中 Dropout 的主要作用是什么？", "difficulty": "中", "options": ["训练时随机失活部分神经元，起正则作用", "增大特征图空间尺寸", "替代反向传播", "把图像转成灰度"], "answer": 0, "explain": "Dropout 训练时以概率 p 把神经元置零，推理时关闭，可缓解过拟合。" },
      { "question": "目标检测模型通常需要预测什么？", "difficulty": "易", "options": ["类别和边界框", "只预测文件名", "只预测图像宽度", "只预测训练时间"], "answer": 0, "explain": "检测同时解决分类和定位。" },
      { "question": "语义分割的输出通常是什么？", "difficulty": "中", "options": ["每个像素的类别", "整张图一个类别", "文件压缩率", "相机快门声"], "answer": 0, "explain": "语义分割是像素级分类。" },
      { "question": "在 CNN 中，1×1 卷积的主要用途是？", "difficulty": "中", "options": ["改变通道数，用于升降维", "改变图像长宽比", "替代激活函数", "替代池化层"], "answer": 0, "explain": "1×1 卷积只改通道数、不改尺寸，常用来升降维和混合通道。" }
    ],
    "judge": [
      { "question": "CNN 的卷积层可以自动学习图像特征。", "difficulty": "易", "answer": true, "explain": "卷积核参数通过训练学习。" },
      { "question": "池化层通常会增大特征图空间尺寸。", "difficulty": "易", "answer": false, "explain": "池化一般降低尺寸。" },
      { "question": "Dropout 在训练时随机失活一部分神经元，推理时关闭。", "difficulty": "中", "answer": true, "explain": "训练时剩余神经元按 1/(1-p) 缩放补偿，推理时所有神经元参与计算。" },
      { "question": "目标检测只需要输出类别，不需要位置。", "difficulty": "易", "answer": false, "explain": "检测必须定位目标。" },
      { "question": "Mask R-CNN 在课程示例中用于实例分割，输出候选框与逐框掩模。", "difficulty": "中", "answer": true, "explain": "Mask R-CNN 的 forward 得到 boxes 与 masks，逐框取类别掩模再贴回。" },
      { "question": "残差连接把输入直接加到输出上，为梯度提供直通路。", "difficulty": "中", "answer": true, "explain": "残差连接 y = F(x) + x 可缓解深层网络的梯度消失与退化。" }
    ],
    "fill": [
      { "question": "CNN 的中文常称为______神经网络。", "difficulty": "易", "answer": "卷积", "explain": "CNN 是 Convolutional Neural Network。" },
      { "question": "目标检测通常输出类别和______框。", "difficulty": "易", "answer": "边界", "explain": "边界框用于描述目标位置。" },
      { "question": "CNN 中卷积层的两个关键设计是局部连接和______共享。", "difficulty": "中", "answer": "权重", "explain": "同一卷积核在整张图上复用，参数量与图像大小无关。" }
    ]
  },
  "eval": {
    "single": [
      { "question": "分类准确率的含义是什么？", "difficulty": "易", "options": ["正确分类样本占全部样本比例", "错误样本占正样本比例", "目标框面积之和", "图像像素平均值"], "answer": 0, "explain": "准确率=正确数/总数。" },
      { "question": "精确率 Precision 关注什么？", "difficulty": "中", "options": ["预测为正的样本中有多少是真的正", "所有真实正样本有多少被找出", "图像有多少像素", "边界框有多大"], "answer": 0, "explain": "Precision=TP/(TP+FP)。" },
      { "question": "召回率 Recall 关注什么？", "difficulty": "中", "options": ["真实正样本中有多少被找出", "预测为正的样本中有多少是真的正", "图像亮度是否变大", "模型参数是否最多"], "answer": 0, "explain": "Recall=TP/(TP+FN)。" },
      { "question": "IoU 用于衡量什么？", "difficulty": "易", "options": ["两个区域的重叠程度", "训练速度", "图像通道数", "颜色饱和度"], "answer": 0, "explain": "IoU=交集面积/并集面积。" },
      { "question": "目标检测中 mAP 是什么类型的指标？", "difficulty": "中", "options": ["综合检测精度指标", "图像压缩指标", "相机焦距指标", "像素亮度指标"], "answer": 0, "explain": "mAP 是 mean Average Precision。" },
      { "question": "混淆矩阵常用于分析什么任务？", "difficulty": "易", "options": ["分类结果", "图像旋转角", "文件读写速度", "网络协议"], "answer": 0, "explain": "混淆矩阵展示各类别预测与真实的对应关系。" },
      { "question": "若两个边界框完全重合，则 IoU 等于多少？", "difficulty": "易", "options": ["1", "0", "0.5", "2"], "answer": 0, "explain": "完全重合时交集等于并集，IoU=1。" },
      { "question": "若两个边界框没有任何重叠，则 IoU 等于多少？", "difficulty": "易", "options": ["0", "1", "0.5", "-1"], "answer": 0, "explain": "无重叠时交集面积为 0。" }
    ],
    "judge": [
      { "question": "准确率在类别极不平衡时可能具有误导性。", "difficulty": "中", "answer": true, "explain": "多数类占比很高时，模型即使忽略少数类也可能准确率很高。" },
      { "question": "IoU 越大，两个区域重叠程度通常越高。", "difficulty": "易", "answer": true, "explain": "IoU 最大为 1。" },
      { "question": "召回率越高表示漏检通常越少。", "difficulty": "中", "answer": true, "explain": "召回率高说明更多真实正样本被找出。" },
      { "question": "Precision 和 Recall 永远完全相同。", "difficulty": "易", "answer": false, "explain": "二者关注点不同，数值不一定相同。" },
      { "question": "mAP 常用于目标检测模型评估。", "difficulty": "易", "answer": true, "explain": "mAP 是检测任务常用指标。" },
      { "question": "混淆矩阵无法显示类别之间的误分类情况。", "difficulty": "易", "answer": false, "explain": "混淆矩阵正是用来显示误分类分布。" }
    ],
    "fill": [
      { "question": "IoU 的中文常称为______比。", "difficulty": "易", "answer": "交并", "explain": "IoU=Intersection over Union。" },
      { "question": "准确率等于正确预测数量除以______数量。", "difficulty": "易", "answer": "总样本", "explain": "Accuracy=正确数/总数。" },
      { "question": "mAP 的英文全称中 m 表示______。", "difficulty": "中", "answer": "mean", "explain": "mAP 是 mean Average Precision。" }
    ]
  },
  "pixel": {
    "single": [
      { "question": "OpenCV 的 cv2.add 对 8 位图像做像素加法时，结果超过 255 会怎样处理？", "difficulty": "中", "options": ["按 256 取模回绕", "饱和截断到 255", "取绝对值", "直接报错"], "answer": 1, "explain": "cv2.add 采用饱和运算，超过 255 时封顶为 255；NumPy 的 + 则会按 uint8 回绕。" },
      { "question": "用 NumPy 对 uint8 图像执行 a + b 时，像素和超过 255 会怎样？", "difficulty": "中", "options": ["对 256 取模回绕", "自动转成浮点数", "保持原值", "饱和到 255"], "answer": 0, "explain": "NumPy 的 uint8 加法会溢出回绕，例如 200 + 100 得到 44，亮处会出现黑斑。" },
      { "question": "cv2.subtract 在像素相减为负时输出什么？", "difficulty": "中", "options": ["饱和到 0", "报错", "取绝对值", "回绕成接近 255 的大数"], "answer": 0, "explain": "OpenCV 的减法同样是饱和运算，负值截断为 0；NumPy 的 - 则会发生回绕。" },
      { "question": "在 y = αx + β 的亮度对比度调节中，α 和 β 分别控制什么？", "difficulty": "中", "options": ["模糊程度与锐化程度", "亮度和对比度", "对比度和亮度", "饱和度与色相"], "answer": 2, "explain": "α 控制对比度，α > 1 增强对比度；β 控制亮度，β > 0 使图像整体变亮。" },
      { "question": "cv2.addWeighted 的主要作用是什么？", "difficulty": "中", "options": ["按权重把两幅图像融合", "统计图像直方图", "检测图像边缘", "缩放图像尺寸"], "answer": 0, "explain": "addWeighted 计算加权和 dst = α·src1 + β·src2 + γ，常用于图像混合与多曝光融合。" },
      { "question": "把图像与掩模做按位与（AND）运算，典型用途是什么？", "difficulty": "中", "options": ["增强图像对比度", "旋转图像", "压缩图像文件", "只保留掩模中白色区域的像素"], "answer": 3, "explain": "掩模为 255 的位置保留原像素，为 0 的位置清零，可用于抠图或提取颜色区域。" },
      { "question": "用同一张密钥图对图像连续做两次按位异或（XOR），结果是什么？", "difficulty": "中", "options": ["全黑图", "加密后的图", "原图", "反色图"], "answer": 2, "explain": "异或满足 (a ⊕ k) ⊕ k = a，因此同一密钥做两次异或可以无损恢复原图。" },
      { "question": "LSB 数字水印通常把信息嵌入图像的哪个部分？", "difficulty": "中", "options": ["颜色空间的名称", "像素值的最低位", "像素值的最高位", "文件头部的注释"], "answer": 1, "explain": "最低位对视觉影响最小，改动后肉眼难以察觉；最高位平面才承载主要亮度结构。" }
    ],
    "judge": [
      { "question": "cv2.add 与 NumPy 的 + 对 8 位图像溢出的处理方式相同。", "difficulty": "易", "answer": false, "explain": "cv2.add 是饱和加法（封顶 255），NumPy 的 + 会按 uint8 回绕，二者不同。" },
      { "question": "OpenCV 的 multiply 在结果超过 255 时会把数据截断为最大值 255。", "difficulty": "中", "answer": true, "explain": "课程指出像素乘法结果大于 255 时类似加法，会截断取最大值。" },
      { "question": "增大 y = αx + β 中的 β 可以整体提高图像亮度。", "difficulty": "易", "answer": true, "explain": "β 是亮度偏置，β > 0 时整幅图变亮。" },
      { "question": "图像与掩模按位与后，掩模为 0 的区域像素会变成 0。", "difficulty": "易", "answer": true, "explain": "任何数与 0 按位与都得到 0，这正是掩模屏蔽无关区域的方式。" },
      { "question": "异或加密是可逆的，用同一密钥再做一次异或即可恢复原图。", "difficulty": "易", "answer": true, "explain": "异或两次同一密钥会抵消，因此可用于简单的图像加密与解密。" },
      { "question": "位平面提取中，最低位平面包含图像最主要的亮度结构。", "difficulty": "中", "answer": false, "explain": "最高位平面才包含主要亮度结构，最低位平面更多是细节与噪声，因此适合藏水印。" }
    ],
    "fill": [
      { "question": "OpenCV 中做饱和加法的函数是 cv2.______。", "difficulty": "易", "answer": "add", "explain": "cv2.add 对溢出做饱和截断。" },
      { "question": "y = αx + β 中控制亮度的参数是______。", "difficulty": "易", "answer": "β", "explain": "α 控制对比度，β 控制亮度。" },
      { "question": "图像加密中常利用按位______运算实现可逆加解密。", "difficulty": "易", "answer": "异或（XOR）", "explain": "同一密钥异或两次可恢复原图。" }
    ]
  },
  "threshold": {
    "single": [
      { "question": "cv2.threshold 返回的两个值分别是什么？", "difficulty": "易", "options": ["实际采用的阈值和处理后的图像", "直方图和图像", "轮廓和层级", "均值和方差"], "answer": 0, "explain": "返回值 retval 是实际采用的阈值（Otsu 时是自动求得的最佳阈值），dst 是处理结果。" },
      { "question": "THRESH_BINARY 对大于阈值的像素如何赋值？", "difficulty": "易", "options": ["设为 maxval", "保持原值", "设为阈值本身", "设为 0"], "answer": 0, "explain": "二值化把大于阈值的像素设为 maxval，小于等于阈值的像素设为 0。" },
      { "question": "THRESH_TRUNC 截断阈值处理的作用是什么？", "difficulty": "中", "options": ["只保留低灰度像素", "自动寻找最佳阈值", "把大于阈值的像素压到阈值，其余保持原值", "把黑白反转"], "answer": 2, "explain": "截断处理将大于阈值的像素变为阈值本身，适合抑制过亮区域。" },
      { "question": "THRESH_TOZERO 对小于等于阈值的像素如何处理？", "difficulty": "中", "options": ["置为阈值", "置为 0", "置为 255", "保持原值"], "answer": 1, "explain": "低阈值零处理把小于等于阈值的像素置 0，大于阈值的像素保持原值。" },
      { "question": "自适应阈值 adaptiveThreshold 中 blockSize 的要求是什么？", "difficulty": "易", "options": ["大于 1 的奇数", "任意偶数", "必须等于 1", "必须是 2 的幂"], "answer": 0, "explain": "blockSize 表示局部邻域大小，必须是大于 1 的奇数。" },
      { "question": "adaptiveThreshold 的 C 参数含义是什么？", "difficulty": "中", "options": ["高斯核的标准差", "图像的最大灰度值", "迭代次数", "从局部统计值中减去的常数"], "answer": 3, "explain": "C 从邻域均值或加权均值中减去，用来调节阈值的松紧。" },
      { "question": "Otsu 二值化自动选择阈值的依据是什么？", "difficulty": "中", "options": ["使直方图峰值最高", "随机选取一个阈值", "使两类类内方差的加权和最小", "使图像平均灰度最大"], "answer": 2, "explain": "Otsu 遍历候选阈值，选择使前景与背景两类类内方差加权和最小的阈值。" },
      { "question": "在 OpenCV 中用 Otsu 自动选阈值，常见写法是？", "difficulty": "易", "options": ["THRESH_BINARY_INV 且不加标志", "THRESH_BINARY + THRESH_OTSU", "THRESH_TRUNC + THRESH_OTSU", "只写 THRESH_OTSU 且 thresh=1"], "answer": 1, "explain": "通常写 cv2.threshold(gray, 0, 255, cv2.THRESH_BINARY + cv2.THRESH_OTSU)。" }
    ],
    "judge": [
      { "question": "全局阈值整幅图只用一个阈值，速度快但难以适应光照不均的图像。", "difficulty": "易", "answer": true, "explain": "全局阈值实现简单，但光照不均时单一阈值往往失效。" },
      { "question": "扫描件、监控画面这类光照不稳定的图像更适合使用自适应阈值。", "difficulty": "易", "answer": true, "explain": "自适应阈值让每个小区域使用自己的阈值，更能适应阴影与曝光不均。" },
      { "question": "当图像直方图呈现明显双峰时，往往适合用 Otsu 自动寻找阈值。", "difficulty": "易", "answer": true, "explain": "双峰分别对应前景与背景，Otsu 正好在两类之间寻找最佳分割阈值。" },
      { "question": "adaptiveThreshold 的 blockSize 可以取任意正整数。", "difficulty": "中", "answer": false, "explain": "blockSize 必须是大于 1 的奇数。" },
      { "question": "ADAPTIVE_THRESH_GAUSSIAN_C 使用邻域的高斯加权平均作为参考。", "difficulty": "中", "answer": true, "explain": "MEAN_C 使用邻域均值，GAUSSIAN_C 使用加权平均，更适合亮度平滑变化的图像。" },
      { "question": "阈值处理只能输出纯黑白二值图，不能保留灰度信息。", "difficulty": "中", "answer": false, "explain": "THRESH_TOZERO、THRESH_TRUNC 等类型会保留部分灰度信息。" }
    ],
    "fill": [
      { "question": "Otsu 阈值化的 OpenCV 标志是 cv2.THRESH______。", "difficulty": "易", "answer": "OTSU", "explain": "与 THRESH_BINARY 等组合使用。" },
      { "question": "自适应阈值中局部邻域大小的参数名是______。", "difficulty": "易", "answer": "blockSize", "explain": "必须是大于 1 的奇数。" },
      { "question": "反二值化的 OpenCV 标志是 THRESH______。", "difficulty": "易", "answer": "BINARY_INV", "explain": "反二值化把大于阈值的像素置 0，其余置 maxval。" }
    ]
  },
  "morph": {
    "single": [
      { "question": "cv2.morphologyEx 中 MORPH_TOPHAT（顶帽）的定义是什么？", "difficulty": "中", "options": ["原图减去开运算结果", "闭运算结果减去原图", "膨胀图减去腐蚀图", "先腐蚀后膨胀"], "answer": 0, "explain": "顶帽 = 原图 - open(原图)，开运算抹除了外部细节，相减后只剩亮背景上的小亮目标。" },
      { "question": "MORPH_BLACKHAT（黑帽）的定义是什么？", "difficulty": "中", "options": ["原图减去开运算结果", "膨胀图加上腐蚀图", "腐蚀图减去膨胀图", "闭运算结果减去原图"], "answer": 3, "explain": "黑帽 = close(原图) - 原图，用于提取亮背景上的小暗目标或暗细线。" },
      { "question": "形态学梯度（MORPH_GRADIENT）等于什么？", "difficulty": "中", "options": ["原图减去阈值图", "高斯图减去拉普拉斯图", "膨胀图减去腐蚀图", "开运算减去闭运算"], "answer": 2, "explain": "形态学梯度 Out = I ⊕ S - I ⊖ S，可用来获得图像的边缘信息。" },
      { "question": "顶帽运算常用于提取哪类目标？", "difficulty": "中", "options": ["图像的颜色直方图", "亮背景上的小亮目标", "亮背景上的小暗目标", "大面积平坦区域"], "answer": 1, "explain": "顶帽突出比周围亮的小结构，如亮背景上的小亮点。" },
      { "question": "黑帽运算常用于提取哪类目标？", "difficulty": "中", "options": ["亮背景上的小暗目标或暗细线", "亮背景上的小亮目标", "大面积平坦区域", "图像的纹理方向"], "answer": 0, "explain": "黑帽突出比周围暗的小结构，如暗点、暗细线。" },
      { "question": "灰度形态学中，灰度腐蚀和灰度膨胀分别更接近什么？", "difficulty": "中", "options": ["局部最大值滤波、局部最小值滤波", "均值滤波、中值滤波", "高通滤波、低通滤波", "局部最小值滤波、局部最大值滤波"], "answer": 3, "explain": "灰度腐蚀取邻域最小值，灰度膨胀取邻域最大值。" },
      { "question": "与 3×3 的 Sobel 算子相比，Scharr 算子的主要特点是什么？", "difficulty": "中", "options": ["只能检测水平边缘", "不需要卷积运算", "计算速度相近但精度更高", "是二阶导数且无方向性"], "answer": 2, "explain": "Scharr 可看作 Sobel 在小核下的增强版，计算速度相同、精度更高，但核不可分离。" },
      { "question": "Laplacian 算子相比 Sobel 的主要特点是什么？", "difficulty": "中", "options": ["不需要任何平滑预处理", "二阶导数、无方向性，但对噪声更敏感", "一阶导数、有方向性", "只对彩色图像有效"], "answer": 1, "explain": "Laplacian 是二阶导数，能响应各方向边缘且无方向性；二阶导数对噪声更敏感，通常先做高斯平滑。" }
    ],
    "judge": [
      { "question": "顶帽等于原图减开运算，黑帽等于闭运算减原图。", "difficulty": "易", "answer": true, "explain": "这是两者的定义式，分别用于突出亮细节与暗细节。" },
      { "question": "形态学梯度可以通过膨胀图减腐蚀图得到图像的边缘信息。", "difficulty": "易", "answer": true, "explain": "膨胀与腐蚀之差反映区域的边界变化。" },
      { "question": "灰度形态学中腐蚀相当于局部最小值滤波，膨胀相当于局部最大值滤波。", "difficulty": "中", "answer": true, "explain": "灰度形态学不再判断是否前景，而是取邻域的极值。" },
      { "question": "Laplacian 二阶导数对噪声不敏感，因此可以直接使用而不需要平滑。", "difficulty": "中", "answer": false, "explain": "二阶导数对噪声更敏感，通常先做 Gaussian 平滑再做 Laplacian（即 LoG）。" },
      { "question": "Scharr 算子与 Sobel 计算速度相近，但精度更高。", "difficulty": "中", "answer": true, "explain": "Scharr 适合 ksize=3 时 Sobel 精度不够的场景。" },
      { "question": "形态学梯度与通过像素差分计算的图像梯度是完全相同的概念。", "difficulty": "中", "answer": false, "explain": "形态学梯度由膨胀减腐蚀得到，强调边界；图像梯度衡量灰度变化率，二者计算思路不同。" }
    ],
    "fill": [
      { "question": "顶帽运算等于原图减去______运算的结果。", "difficulty": "易", "answer": "开", "explain": "顶帽 = 原图 - open(原图)。" },
      { "question": "黑帽运算等于______运算的结果减去原图。", "difficulty": "易", "answer": "闭", "explain": "黑帽 = close(原图) - 原图。" },
      { "question": "形态学梯度等于膨胀图减去______图。", "difficulty": "易", "answer": "腐蚀", "explain": "MORPH_GRADIENT = 膨胀 - 腐蚀。" }
    ]
  },
  "contour": {
    "single": [
      { "question": "OpenCV 的 findContours 把图像中的什么视为前景？", "difficulty": "易", "options": ["白色物体、黑色背景", "黑色物体、白色背景", "所有灰度大于 128 的区域", "所有彩色像素"], "answer": 0, "explain": "在 OpenCV 中查找轮廓就像在黑色背景中找白色物体，因此输入二值图应保证前景为白。" },
      { "question": "RETR_EXTERNAL 检索模式的含义是什么？", "difficulty": "中", "options": ["返回所有轮廓但不建立父子关系", "组织为两层结构", "保留完整层级树", "只保留最外层轮廓"], "answer": 3, "explain": "RETR_EXTERNAL 只提取最外层轮廓，适合只关心目标外边界的情况。" },
      { "question": "RETR_TREE 与 RETR_LIST 的主要区别是什么？", "difficulty": "中", "options": ["RETR_LIST 保留层级关系", "两者完全相同", "RETR_TREE 保留完整的父子层级关系", "RETR_TREE 只返回外轮廓"], "answer": 2, "explain": "RETR_LIST 返回所有轮廓但不建立父子关系，RETR_TREE 保留完整层级树。" },
      { "question": "CHAIN_APPROX_SIMPLE 的作用是什么？", "difficulty": "中", "options": ["拟合轮廓的凸包", "压缩轮廓，只保留关键点", "返回轮廓上的每一个边界点", "计算轮廓面积"], "answer": 1, "explain": "CHAIN_APPROX_SIMPLE 只保存水平、垂直或对角方向的端点，减少轮廓点数。" },
      { "question": "用 cv2.moments 求轮廓质心时，cx 和 cy 的正确计算式是？", "difficulty": "中", "options": ["cx = m10/m00，cy = m01/m00", "cx = m00/m10，cy = m00/m01", "cx = m01/m00，cy = m10/m00", "cx = m00/m01，cy = m00/m10"], "answer": 0, "explain": "一阶矩除以零阶矩得到质心：cx = M['m10']/M['m00']，cy = M['m01']/M['m00']。" },
      { "question": "Hu 矩的重要性质是什么？", "difficulty": "中", "options": ["只对平移不变", "只对颜色变化不变", "与形状完全无关", "对平移、尺度、旋转具有不变性"], "answer": 3, "explain": "Hu 矩由二阶和三阶归一化中心矩组合得到，满足平移、伸缩、旋转不变性，可用于形状匹配。" },
      { "question": "convexityDefects 要求 convexHull 使用哪个参数？", "difficulty": "中", "options": ["clockwise=True", "任意参数均可", "returnPoints=False，返回轮廓点索引", "returnPoints=True，返回凸包顶点坐标"], "answer": 2, "explain": "convexityDefects 只接受索引形式的凸包，因此必须先 convexHull(..., returnPoints=False)。" },
      { "question": "approxPolyDP 中参数 epsilon 的作用是什么？", "difficulty": "中", "options": ["控制凸包方向", "控制多边形近似的精度，越大简化越强", "控制轮廓面积阈值", "控制图像二值化阈值"], "answer": 1, "explain": "epsilon 是原始轮廓与近似多边形之间的最大允许偏差，常取 arcLength 的一定比例。" }
    ],
    "judge": [
      { "question": "轮廓强调对象边界与封闭区域，边缘强调灰度或颜色的突变位置。", "difficulty": "易", "answer": true, "explain": "边缘图往往是轮廓提取的前一步，但两者概念不同。" },
      { "question": "findContours 通常输入二值图像，且前景应为白色。", "difficulty": "易", "answer": true, "explain": "OpenCV 在黑色背景中查找白色物体，前景不干净会得到破碎或错误轮廓。" },
      { "question": "轮廓的中心矩只具有平移不变性。", "difficulty": "中", "answer": true, "explain": "中心矩以质心为原点，只具有平移不变性；归一化后才具有尺度不变性。" },
      { "question": "归一化中心矩具有尺度不变性。", "difficulty": "中", "answer": true, "explain": "归一化中心矩 ν_ji = μ_ji / m00^((i+j)/2+1) 具有尺度不变性。" },
      { "question": "凸包与原始轮廓之间的凹陷区域就是凸缺陷。", "difficulty": "易", "answer": true, "explain": "convexityDefects 给出的就是这些凹陷，可用于手势指缝检测等。" },
      { "question": "matchShapes 的返回值越大，表示两个形状越相似。", "difficulty": "中", "answer": false, "explain": "matchShapes 返回的距离越小越相似，自己与自己比较时结果为 0。" }
    ],
    "fill": [
      { "question": "计算轮廓面积的 OpenCV 函数是 cv2.______。", "difficulty": "易", "answer": "contourArea", "explain": "面积可用于筛掉噪声轮廓。" },
      { "question": "计算轮廓周长的 OpenCV 函数是 cv2.______。", "difficulty": "易", "answer": "arcLength", "explain": "常与 closed 参数配合使用。" },
      { "question": "求轮廓凸包的 OpenCV 函数是 cv2.______。", "difficulty": "易", "answer": "convexHull", "explain": "返回凸包顶点或索引。" }
    ]
  },
  "segment": {
    "single": [
      { "question": "分水岭算法把图像看作什么？", "difficulty": "易", "options": ["地形图，像素强度代表海拔", "概率分布", "频域信号", "树形结构"], "answer": 0, "explain": "分水岭把灰度图视为地形，局部最小值是盆地底部，盆地边缘是分水岭线。" },
      { "question": "分水岭算法产生过度分割的主要原因是什么？", "difficulty": "中", "options": ["阈值取得过大", "图像分辨率太低", "颜色空间选错", "图像中存在大量细小的局部极值点"], "answer": 3, "explain": "噪声和干扰带来的细小局部极值会产生大量小区域，导致过度分割。" },
      { "question": "缓解分水岭过度分割的常用办法是什么？", "difficulty": "中", "options": ["只保留最大轮廓", "先做傅里叶变换", "使用基于标记（markers）的分水岭", "直接把阈值调大"], "answer": 2, "explain": "先构造确定前景、确定背景等标记，让分水岭从标记出发扩张，避免噪声极值被分割。" },
      { "question": "distanceTransform 计算的是什么？", "difficulty": "中", "options": ["图像的直方图", "二值图中非零像素到最近零像素的距离", "图像的梯度幅值", "图像的平均灰度"], "answer": 1, "explain": "距离变换结果中，越靠近前景中心值越大，越靠近边界值越小。" },
      { "question": "connectedComponents 会把背景标记为什么值？", "difficulty": "易", "options": ["0", "1", "255", "-1"], "answer": 0, "explain": "背景被标记为 0，其他连通区域用从 1 开始的整数标记。" },
      { "question": "高斯金字塔的每一层尺寸通常是上一层的多少？", "difficulty": "易", "options": ["1/4", "2 倍", "保持不变", "1/2"], "answer": 3, "explain": "pyrDown 每次把图像缩小为原来的一半，面积变为四分之一。" },
      { "question": "cv2.pyrUp 把低分辨率图像放大后，分辨率会怎样变化？", "difficulty": "中", "options": ["保持不变", "自动去除噪声", "尺寸变大，但不会凭空增加真实细节", "完全恢复原始细节"], "answer": 2, "explain": "pyrUp 只是上采样，尺寸变大但分辨率不会真正增加，细节需要拉普拉斯金字塔补回。" },
      { "question": "拉普拉斯金字塔的每一层表示什么？", "difficulty": "中", "options": ["图像的颜色直方图", "降采样过程中丢失的信息", "原始图像本身", "图像梯度的方向"], "answer": 1, "explain": "拉普拉斯层是高斯层与其下一层上采样结果之差，记录降采样时损失的信息。" }
    ],
    "judge": [
      { "question": "分水岭算法对噪声敏感，通常需要仔细调整参数。", "difficulty": "易", "answer": true, "explain": "噪声会引起过度分割，需要预处理、标记或调参。" },
      { "question": "标记图像中的确定前景、确定背景和未知区域可以由阈值、形态学与距离变换构造。", "difficulty": "中", "answer": true, "explain": "典型流程是 Otsu + 开运算 + 距离变换取核心前景，再用膨胀背景作差得到未知区域。" },
      { "question": "对距离变换结果阈值化后，越靠近前景中心的位置值越大。", "difficulty": "易", "answer": true, "explain": "距离变换反映像素到最近背景点的距离，中心最大、边界趋近 0。" },
      { "question": "未知区域可以由膨胀后的背景与确定前景作差得到。", "difficulty": "中", "answer": true, "explain": "确定前景与确定背景之外的区域就是未知区域。" },
      { "question": "高斯金字塔的每一层都是上一层的一半大小。", "difficulty": "易", "answer": true, "explain": "每次 pyrDown 尺寸减半，形成多尺度表示。" },
      { "question": "只用 pyrUp 上采样就能无损还原原始图像。", "difficulty": "中", "answer": false, "explain": "pyrUp 只能得到模糊的上采样图，必须加上拉普拉斯金字塔的细节层才能还原。" }
    ],
    "fill": [
      { "question": "分水岭算法的 OpenCV 函数是 cv2.______。", "difficulty": "易", "answer": "watershed", "explain": "配合标记图像使用。" },
      { "question": "连通域标记的 OpenCV 函数是 cv2.______。", "difficulty": "易", "answer": "connectedComponents", "explain": "背景标记为 0。" },
      { "question": "构建高斯金字塔降采样的 OpenCV 函数是 cv2.______。", "difficulty": "易", "answer": "pyrDown", "explain": "尺寸变为原来的一半。" }
    ]
  },
  "template": {
    "single": [
      { "question": "模板匹配的基本思想是什么？", "difficulty": "易", "options": ["在较大图像上滑动模板并比较像素相似度", "训练分类器识别目标", "提取关键点后进行匹配", "用神经网络做语义分割"], "answer": 0, "explain": "模板匹配把模板在图像上逐位置滑动，按匹配方法计算相似度响应图。" },
      { "question": "TM_SQDIFF 方法的最佳匹配对应响应图上的什么值？", "difficulty": "易", "options": ["最大值", "平均值", "中位数", "最小值"], "answer": 3, "explain": "平方差和越小表示模板与窗口越相似，因此取最小值。" },
      { "question": "TM_CCOEFF_NORMED 方法的最佳匹配对应响应图上的什么值？", "difficulty": "易", "options": ["固定为 0", "固定为 1", "最大值", "最小值"], "answer": 2, "explain": "相关系数越大表示越相似，因此取最大值。" },
      { "question": "下列哪种匹配方法更能削弱整体亮度偏移的影响？", "difficulty": "中", "options": ["固定阈值二值化", "TM_CCOEFF_NORMED", "TM_SQDIFF", "TM_CCORR"], "answer": 1, "explain": "相关系数方法先减去均值，更能削弱整体亮度偏移的影响。" },
      { "question": "cv2.minMaxLoc 在模板匹配中的作用是什么？", "difficulty": "易", "options": ["找出响应图的最值及其位置", "计算图像直方图", "绘制目标轮廓", "做高斯滤波"], "answer": 0, "explain": "单目标匹配常用 minMaxLoc 找到最佳匹配位置，再结合模板尺寸画框。" },
      { "question": "多模板匹配本质上是什么？", "difficulty": "中", "options": ["一次匹配多个尺度", "只匹配一个模板一次", "特征点匹配", "多次“单模板多目标匹配”"], "answer": 3, "explain": "多模板匹配相当于对每个模板分别做一次多目标匹配。" },
      { "question": "模板匹配对下列哪种变化最敏感？", "difficulty": "易", "options": ["通道存储顺序", "操作系统类型", "尺度与旋转变化", "图像文件格式"], "answer": 2, "explain": "模板匹配直接比较像素分布，对尺度、旋转、光照、遮挡与形变都较敏感。" },
      { "question": "车牌识别流程中，定位车牌常用什么特征筛选轮廓？", "difficulty": "中", "options": ["面积最小", "宽高比约为 3:1", "圆形度最大", "颜色必须为黑色"], "answer": 1, "explain": "课程流程中按宽 > 3×高筛选面积最大的轮廓来定位车牌。" }
    ],
    "judge": [
      { "question": "模板匹配不需要提前训练模型，直观且实现简单。", "difficulty": "易", "answer": true, "explain": "它直接在图像上滑动模板比较像素，无需训练。" },
      { "question": "TM_SQDIFF_NORMED 的归一化值在 0 到 1 之间。", "difficulty": "中", "answer": true, "explain": "平方差和归一化后值域为 0 到 1，越小越好。" },
      { "question": "TM_CCOEFF_NORMED 的归一化值在 0 到 1 之间。", "difficulty": "中", "answer": false, "explain": "相关系数归一化后的值域是 -1 到 1。" },
      { "question": "matchTemplate 的输出是一张响应图，而不是矩形框。", "difficulty": "易", "answer": true, "explain": "响应图每个位置表示模板放在该处有多像，需要再定位和画框。" },
      { "question": "多目标匹配可以在响应图上设阈值，并提取所有超过阈值的位置。", "difficulty": "中", "answer": true, "explain": "阈值筛选后还需结合模板尺寸还原矩形框，并处理重叠。" },
      { "question": "模板匹配能自然解决目标的缩放和旋转问题。", "difficulty": "中", "answer": false, "explain": "模板匹配对尺度和旋转敏感，通常需要多尺度/多角度模板或改用特征匹配。" }
    ],
    "fill": [
      { "question": "模板匹配的 OpenCV 函数是 cv2.______。", "difficulty": "易", "answer": "matchTemplate", "explain": "返回相似度响应图。" },
      { "question": "查找响应图最大值、最小值及其位置的函数是 cv2.______。", "difficulty": "易", "answer": "minMaxLoc", "explain": "单目标匹配常用。" },
      { "question": "平方差匹配方法的标志是 TM______。", "difficulty": "易", "answer": "SQDIFF", "explain": "值越小越相似。" }
    ]
  },
  "mlbase": {
    "single": [
      { "question": "机器学习按监督程度划分，通常不包括下列哪一项？", "difficulty": "易", "options": ["编译优化", "监督学习", "无监督学习", "强化学习"], "answer": 0, "explain": "常见划分包括监督、无监督、半监督和强化学习，编译优化不属于此分类。" },
      { "question": "下列哪项属于监督学习任务？", "difficulty": "易", "options": ["聚类", "降维", "关联规则", "回归与分类"], "answer": 3, "explain": "监督学习利用带标签数据做回归或分类；聚类与降维属于无监督学习。" },
      { "question": "训练集、验证集、测试集的作用分别是什么？", "difficulty": "易", "options": ["验证、训练、测试", "训练、训练、验证", "建立模型、确定模型复杂度（超参数）、检验最终模型性能", "训练、测试、训练"], "answer": 2, "explain": "训练集用于建立模型，验证集用于选择超参数，测试集用于检验被选模型的泛化性能。" },
      { "question": "判别式模型直接学习什么？", "difficulty": "中", "options": ["图像像素矩阵", "决策函数或条件概率 P(Y|X)", "联合分布 P(X,Y)", "无监督的簇结构"], "answer": 1, "explain": "判别式模型直接学习决策边界或条件概率，不描述样本如何生成。" },
      { "question": "生成式模型通常学习什么？", "difficulty": "中", "options": ["联合概率分布 P(X,Y)", "仅条件概率 P(Y|X)", "仅决策边界", "仅类别标签"], "answer": 0, "explain": "生成式模型先学联合分布，再由贝叶斯定理推出条件概率。" },
      { "question": "关于 k 折交叉验证，下列说法正确的是？", "difficulty": "中", "options": ["留一法不需要训练", "交叉验证只能做一次", "k 必须等于样本数", "把数据分成 k 个不重合子集，轮流用 k-1 个训练、1 个验证"], "answer": 3, "explain": "k 折交叉验证每次用一个子集验证、其余 k-1 个训练，最后对 k 次结果求平均。" },
      { "question": "学习曲线中“训练误差低、验证误差高且间距大”通常说明什么？", "difficulty": "易", "options": ["数据无噪声", "模型太简单", "过拟合", "欠拟合"], "answer": 2, "explain": "训练误差低而验证误差高说明模型过度拟合训练集，泛化能力差。" },
      { "question": "ROC 曲线的横轴和纵轴分别是什么？", "difficulty": "中", "options": ["样本数、迭代次数", "假阳性率 FPR、真阳性率 TPR", "精确率、召回率", "训练误差、验证误差"], "answer": 1, "explain": "ROC 曲线显示真阳性率（灵敏度）与假阳性率（1-特异性）之间的关系，AUC 为其下面积。" }
    ],
    "judge": [
      { "question": "训练误差小但泛化误差大，通常说明模型过拟合。", "difficulty": "易", "answer": true, "explain": "过拟合的典型表现是训练误差很低而测试/泛化误差明显升高。" },
      { "question": "欠拟合表现为训练误差和验证误差都较高。", "difficulty": "易", "answer": true, "explain": "模型表达能力不足时训练集和验证集都学不好。" },
      { "question": "模型参数由学习确定，超参数在训练前设定且训练过程中保持不变。", "difficulty": "中", "answer": true, "explain": "参数由学习算法确定，超参数（如学习率、正则化系数）由人工设定。" },
      { "question": "留一交叉验证的折数等于样本数。", "difficulty": "中", "answer": true, "explain": "每次留一个样本做验证，共重复 n 次。" },
      { "question": "生成式模型可以直接由判别式模型得到。", "difficulty": "中", "answer": false, "explain": "由生成模型可以得到判别模型，但由判别模型得不到生成模型。" },
      { "question": "信息熵越大，表示样本集合的纯度越高。", "difficulty": "中", "answer": false, "explain": "信息熵越小表示样本集合纯度越高。" }
    ],
    "fill": [
      { "question": "训练集用于建立模型，验证集用于选择______，测试集用于检验最终性能。", "difficulty": "易", "answer": "超参数", "explain": "超参数在训练前设定。" },
      { "question": "留一交叉验证的英文缩写是______。", "difficulty": "中", "answer": "LOOCV", "explain": "Leave-One-Out Cross-Validation。" },
      { "question": "分类任务中衡量两个概率分布差异的常用损失是______损失。", "difficulty": "中", "answer": "交叉熵", "explain": "交叉熵也常用于逻辑回归的损失函数。" }
    ]
  },
  "linear": {
    "single": [
      { "question": "线性回归的训练目标通常是什么？", "difficulty": "易", "options": ["最小化预测误差（如均方误差）", "最大化类别间隔", "最小化信息熵", "最大化直方图峰值"], "answer": 0, "explain": "线性回归寻找使误差（通常为 MSE）最小的参数。" },
      { "question": "一元线性回归模型 y = wx + b 中，w 和 b 分别是什么？", "difficulty": "易", "options": ["截距与斜率", "学习率与阈值", "特征与标签", "斜率（权重）与截距"], "answer": 3, "explain": "w 是权重/斜率，b 是偏置/截距。" },
      { "question": "正规方程（normal equation）的作用是什么？", "difficulty": "中", "options": ["计算信息增益", "做交叉验证", "直接求线性回归的解析解", "迭代优化逻辑回归"], "answer": 2, "explain": "正规方程通过矩阵运算一次性求出线性回归的最优参数。" },
      { "question": "逻辑回归使用什么函数把线性输出映射为概率？", "difficulty": "易", "options": ["阶跃函数", "Sigmoid", "ReLU", "Softmax（二分类单输出）"], "answer": 1, "explain": "逻辑回归使用 Sigmoid 函数把线性输出映射到 (0,1) 区间，表示属于正类的概率。" },
      { "question": "逻辑回归默认的决策阈值是多少？", "difficulty": "易", "options": ["0.5", "0", "1", "0.1"], "answer": 0, "explain": "通常取 0.5，概率大于等于 0.5 判为正类；实际场景可根据代价调整。" },
      { "question": "Softmax 函数的作用是什么？", "difficulty": "中", "options": ["把概率转换为实数", "计算梯度", "对图像做归一化", "把 K 个类别的得分转化为和为 1 的概率分布"], "answer": 3, "explain": "Softmax 对得分向量取指数并归一化，输出每个类别的概率，且所有概率之和为 1。" },
      { "question": "对于 n 个类别的多分类，一对一（OvO）策略需要训练多少个二分类器？", "difficulty": "中", "options": ["n-1", "2n", "n(n-1)/2", "n"], "answer": 2, "explain": "OvO 把 n 个类别两两配对，共训练 n(n-1)/2 个二分类器，再投票决定类别。" },
      { "question": "一对其余（OvR）策略需要训练多少个二分类器？", "difficulty": "中", "options": ["n²", "n", "n(n-1)/2", "1"], "answer": 1, "explain": "OvR 每次把一个类别作为正例、其余作为反例，共训练 n 个二分类器。" }
    ],
    "judge": [
      { "question": "逻辑回归虽然名字带“回归”，但常用于二分类任务。", "difficulty": "易", "answer": true, "explain": "逻辑回归输出属于正类的概率，是经典的二分类模型。" },
      { "question": "逻辑回归的损失函数可由最大似然推导，等价于交叉熵。", "difficulty": "中", "answer": true, "explain": "课程中由最大似然得到负对数似然损失，实际上就是交叉熵。" },
      { "question": "逻辑回归的损失函数是凸函数，因此梯度下降可以找到全局最小值。", "difficulty": "中", "answer": true, "explain": "该成本函数是凸函数，梯度下降等优化算法可保证收敛到全局最小。" },
      { "question": "Softmax 可以用于在一张图中同时识别多个互不排斥的目标。", "difficulty": "中", "answer": false, "explain": "Softmax 一次只能预测一个类别，只适用于互斥类别。" },
      { "question": "线性回归既可以求解析解，也可以用梯度下降求解。", "difficulty": "中", "answer": true, "explain": "特征少时可用正规方程，特征多或模型无闭式解时更常用梯度下降。" },
      { "question": "对于同样的多分类问题，OvO 训练的分类器数量通常比 OvR 少。", "difficulty": "中", "answer": false, "explain": "OvO 需要 n(n-1)/2 个，通常比 OvR 的 n 个更多。" }
    ],
    "fill": [
      { "question": "逻辑回归中把线性输出映射到 (0,1) 的函数是______函数。", "difficulty": "易", "answer": "Sigmoid", "explain": "Sigmoid 输出可解释为正类概率。" },
      { "question": "多分类中把得分向量归一化为概率分布的函数是______。", "difficulty": "易", "answer": "Softmax", "explain": "Softmax 输出各类概率且和为 1。" },
      { "question": "n 个类别的一对一策略需要训练______个二分类器。", "difficulty": "中", "answer": "n(n-1)/2", "explain": "两两配对的数量。" }
    ]
  },
  "optim": {
    "single": [
      { "question": "梯度下降中参数的更新方向是什么？", "difficulty": "易", "options": ["负梯度方向", "正梯度方向", "随机方向", "垂直于梯度的方向"], "answer": 0, "explain": "梯度指向函数增长最快的方向，因此沿负梯度方向更新以最小化损失。" },
      { "question": "学习率过大可能导致什么？", "difficulty": "易", "options": ["收敛过慢", "模型欠拟合", "梯度恒为 0", "跨过最小值、震荡甚至发散"], "answer": 3, "explain": "学习率过大可能跳过最小值，在谷底两侧震荡，甚至使损失发散。" },
      { "question": "全批量梯度下降（FGD）每次参数更新使用多少样本？", "difficulty": "易", "options": ["固定小批量", "随机一半样本", "全部训练样本", "1 个样本"], "answer": 2, "explain": "FGD 每一步都使用整批训练数据计算梯度。" },
      { "question": "随机梯度下降（SGD）每次参数更新使用多少样本？", "difficulty": "易", "options": ["一半样本", "1 个随机样本", "全部样本", "固定小批量"], "answer": 1, "explain": "SGD 每步从训练集中随机选一个实例计算梯度，更新快但波动大。" },
      { "question": "小批量梯度下降中 batch size 通常取什么值？", "difficulty": "中", "options": ["32、64、128 等", "必须为 1", "必须等于样本总数", "任意质数"], "answer": 0, "explain": "小批量常取 32、64、128 等 2 的指数倍，便于向量化计算。" },
      { "question": "L2 正则化（岭回归）的惩罚项是什么？", "difficulty": "易", "options": ["λ∑|θ_i|", "λ∑log|θ_i|", "没有惩罚项", "λ∑θ_i²"], "answer": 3, "explain": "岭回归使用 L2 范数平方作为惩罚项，使权重等比缩减。" },
      { "question": "L1 正则化（Lasso）相比 L2 的主要特点是什么？", "difficulty": "中", "options": ["完全不能处理多重共线性", "一定有闭式解", "容易产生稀疏解，可用于特征选择", "参数只会等比缩减"], "answer": 2, "explain": "L1 惩罚容易把部分系数压到 0，得到稀疏模型；一般没有闭式解。" },
      { "question": "早停（early stopping）的基本思想是什么？", "difficulty": "中", "options": ["训练前就停止", "验证性能不再提升时停止训练，防止过拟合", "训练误差最小时立即停止", "固定只训练 1 轮"], "answer": 1, "explain": "早停通过监控验证集性能，在性能不再显著提高时停止训练，本身也是一种正则化。" }
    ],
    "judge": [
      { "question": "特征归一化/标准化可以让损失曲面更接近圆形，加快梯度下降收敛。", "difficulty": "易", "answer": true, "explain": "特征尺度接近后，等高线更接近圆形，寻优路径更平缓。" },
      { "question": "梯度下降前对训练样本洗牌有助于满足独立同分布假设。", "difficulty": "中", "answer": true, "explain": "训练实例应独立同分布，训练过程中对实例进行洗牌有助于平均而言拉向全局最优。" },
      { "question": "L1 正则化在 0 处不可导，一般没有像岭回归那样的闭式解。", "difficulty": "中", "answer": true, "explain": "Lasso 一般通过坐标下降或次梯度求解。" },
      { "question": "使用岭回归前通常需要对特征做标准化。", "difficulty": "中", "answer": true, "explain": "岭回归的惩罚对特征尺度敏感，未标准化时小尺度特征容易被忽略。" },
      { "question": "正则化系数 λ 越大越好。", "difficulty": "中", "answer": false, "explain": "λ 过大会压制模型学习能力导致欠拟合，需要在欠拟合与过拟合之间调节。" },
      { "question": "欠拟合时可以通过增加模型复杂度或减小正则化系数来改善。", "difficulty": "中", "answer": true, "explain": "欠拟合说明模型表达能力不足，可加特征、增复杂度或减小正则化。" }
    ],
    "fill": [
      { "question": "梯度下降中控制每一步更新步长的超参数是______。", "difficulty": "易", "answer": "学习率", "explain": "学习率决定每次参数更新的步长。" },
      { "question": "L1 正则化又称______回归。", "difficulty": "易", "answer": "套索（Lasso）", "explain": "Lasso 容易得到稀疏解。" },
      { "question": "L2 正则化又称______回归。", "difficulty": "易", "answer": "岭（Ridge）", "explain": "岭回归使用 L2 惩罚项。" }
    ]
  },
  "knn": {
    "single": [
      { "question": "KNN 属于哪类学习方法？", "difficulty": "易", "options": ["惰性学习（非泛化学习）", "急切学习", "生成式模型", "强化学习"], "answer": 0, "explain": "KNN 训练阶段只保存样本，预测时才计算距离，属于惰性学习。" },
      { "question": "KNN 的三要素不包括下列哪一项？", "difficulty": "易", "options": ["距离度量", "k 值选择", "决策规则", "学习率"], "answer": 3, "explain": "KNN 三要素是距离度量、k 值选择和决策规则。" },
      { "question": "闵可夫斯基距离中 p = 1 对应哪种距离？", "difficulty": "易", "options": ["切比雪夫距离", "汉明距离", "曼哈顿距离", "欧氏距离"], "answer": 2, "explain": "p = 1 为曼哈顿距离，p = 2 为欧氏距离，p → ∞ 为切比雪夫距离。" },
      { "question": "闵可夫斯基距离中 p = 2 对应哪种距离？", "difficulty": "易", "options": ["汉明距离", "欧氏距离", "曼哈顿距离", "切比雪夫距离"], "answer": 1, "explain": "p = 2 时闵可夫斯基距离退化为欧氏距离。" },
      { "question": "当 p → ∞ 时，闵可夫斯基距离趋于哪种距离？", "difficulty": "中", "options": ["切比雪夫距离", "曼哈顿距离", "欧氏距离", "余弦距离"], "answer": 0, "explain": "p 趋于无穷时，闵可夫斯基距离趋于各维差值的最大值，即切比雪夫距离。" },
      { "question": "KNN 中 k 值过小可能导致什么？", "difficulty": "中", "options": ["欠拟合，边界过于平滑", "模型过于平滑", "无法计算距离", "过拟合，决策边界贴着训练点"], "answer": 3, "explain": "k 小则邻域窄、模型复杂，容易受噪声影响而过拟合。" },
      { "question": "KNN 中 k 值过大可能导致什么？", "difficulty": "中", "options": ["计算量降为 0", "距离失效", "欠拟合，边界过于平滑", "过拟合"], "answer": 2, "explain": "k 大则邻域宽、模型平滑，可能钝到分不开相近类别。" },
      { "question": "构造 KD 树时，通常优先选择哪个维度作为划分轴？", "difficulty": "中", "options": ["永远是最后一维", "方差较大的维度", "方差最小的维度", "永远是第一维"], "answer": 1, "explain": "优先选方差较大的维度更能区分样本，使子空间更均衡。" }
    ],
    "judge": [
      { "question": "KNN 训练阶段只是保存样本，没有显式训练过程。", "difficulty": "易", "answer": true, "explain": "KNN 是惰性学习，训练阶段只存储训练数据。" },
      { "question": "KNN 既可用于分类，也可用于回归。", "difficulty": "易", "answer": true, "explain": "分类用多数表决，回归用邻居标签的均值。" },
      { "question": "KNN 对特征尺度不敏感，因此不需要归一化。", "difficulty": "中", "answer": false, "explain": "KNN 高度依赖距离度量与特征尺度，未归一化时大尺度特征会主导距离。" },
      { "question": "KD 树搜索最近邻时，可以用当前最优距离形成超球体来剪掉不可能包含更近点的子树。", "difficulty": "中", "answer": true, "explain": "超球体与子空间不相交时即可跳过该子树。" },
      { "question": "Ball Tree 在 OpenCV 的 KNN 中已经实现并可选。", "difficulty": "中", "answer": false, "explain": "OpenCV 未实现球树，setAlgorithmType 只支持暴力搜索与 KD 树。" },
      { "question": "在高维空间中，KNN 的距离区分度可能下降。", "difficulty": "中", "answer": true, "explain": "维数灾难使任意两点距离趋于相等，最近邻判别力下降。" }
    ],
    "fill": [
      { "question": "衡量两个二进制串差异的常用距离是______距离。", "difficulty": "易", "answer": "汉明（Hamming）", "explain": "汉明距离统计对应位不同的个数。" },
      { "question": "KD 树递归选择划分维度和该维度上的______来切分空间。", "difficulty": "中", "answer": "中位数", "explain": "用垂直于坐标轴的超平面切分。" },
      { "question": "KNN 分类任务常用的决策规则是多数______。", "difficulty": "易", "answer": "表决（投票）", "explain": "也可使用距离加权投票。" }
    ]
  },
  "svm": {
    "single": [
      { "question": "SVM 的决策边界来自什么？", "difficulty": "易", "options": ["最大间隔超平面", "最小二乘拟合直线", "信息增益最大的划分", "最近邻投票"], "answer": 0, "explain": "SVM 寻找能把两类分开且间隔最大的超平面。" },
      { "question": "SVM 中的“支持向量”指什么？", "difficulty": "易", "options": ["所有训练样本", "被噪声污染的样本", "权重最大的特征", "位于类别边缘、决定间隔和决策面的关键样本"], "answer": 3, "explain": "支持向量是决定间隔和决策面的关键样本，其他样本对模型无影响。" },
      { "question": "线性 SVM 中两条支撑超平面之间的间隔等于什么？", "difficulty": "中", "options": ["1/||w||", "||w||", "2/||w||", "||w||/2"], "answer": 2, "explain": "两条支撑超平面的距离（间隔）为 γ = 2/||w||。" },
      { "question": "最大化间隔等价于最小化什么？", "difficulty": "中", "options": ["损失函数值", "||w||²/2", "||w||", "样本数量"], "answer": 1, "explain": "最大化 2/||w|| 等价于最小化 ||w||²/2，并带有分类约束。" },
      { "question": "核技巧的作用是什么？", "difficulty": "中", "options": ["隐式地把样本映射到高维空间，避免显式计算 φ(x)", "减少样本数量", "替代标签", "做特征归一化"], "answer": 0, "explain": "核函数直接给出高维空间中的内积，绕过了显式映射与高维内积的困难。" },
      { "question": "下列哪个是高斯核（RBF 核）的表达式？", "difficulty": "中", "options": ["xiᵀxj", "(xiᵀxj)^d", "tanh(βxiᵀxj + θ)", "exp(-||xi - xj||²/(2σ²))"], "answer": 3, "explain": "高斯核为 exp(-||xi - xj||²/(2σ²))，其中 σ 为带宽，是最常用的核。" },
      { "question": "软间隔 SVM 中惩罚系数 C 越大，通常意味着什么？", "difficulty": "中", "options": ["与间隔完全无关", "核带宽更大", "更不能容忍训练错误，间隔更窄，易过拟合", "对误分类更宽容，间隔更宽"], "answer": 2, "explain": "C 越大越不能容忍训练错误，间隔变窄，容易过拟合；C 小则更宽容，易欠拟合。" },
      { "question": "SVM 使用的损失函数是什么？", "difficulty": "中", "options": ["平方损失", "铰链损失 hinge loss", "交叉熵损失", "0-1 损失"], "answer": 1, "explain": "软间隔 SVM 使用铰链损失 max(0, 1 - z)，凸且连续，便于优化。" }
    ],
    "judge": [
      { "question": "SVM 的目标不是仅仅把训练集分开，而是让分类边界尽量远离两类样本。", "difficulty": "易", "answer": true, "explain": "SVM 追求最大间隔，提高泛化能力。" },
      { "question": "对偶问题中，α_i = 0 的样本与最终模型无关。", "difficulty": "中", "answer": true, "explain": "只有 α_i > 0 的样本是支持向量，α_i = 0 的样本不影响决策函数。" },
      { "question": "高斯核的带宽 γ 越大，单个样本的影响范围越小，边界越复杂。", "difficulty": "中", "answer": true, "explain": "γ 大则影响范围小、支持向量少、边界更复杂，容易过拟合。" },
      { "question": "线性核适合文本等高维稀疏数据。", "difficulty": "中", "answer": true, "explain": "高维稀疏数据常用线性核，训练快且效果稳定。" },
      { "question": "使用核 SVM 前通常不需要对特征做标准化。", "difficulty": "中", "answer": false, "explain": "调参时通常先标准化特征，再用交叉验证联合搜索 C 和 γ。" },
      { "question": "软间隔允许一部分样本违反间隔约束。", "difficulty": "易", "answer": true, "explain": "引入松弛变量 ξ_i 后，允许部分样本落在间隔内或被分错。" }
    ],
    "fill": [
      { "question": "核函数需满足______定理，即对应的核矩阵半正定。", "difficulty": "中", "answer": "Mercer", "explain": "并非任意对称函数都能作为核函数。" },
      { "question": "软间隔 SVM 引入______变量 ξ_i，把损失改写成约束。", "difficulty": "中", "answer": "松弛（slack）", "explain": "松弛变量允许样本违反间隔约束。" },
      { "question": "高斯核的______参数决定单个样本的影响范围。", "difficulty": "中", "answer": "带宽（γ 或 σ）", "explain": "γ 大则影响范围小。" }
    ]
  },
  "cluster": {
    "single": [
      { "question": "聚类属于哪类学习？", "difficulty": "易", "options": ["无监督学习", "监督学习", "强化学习", "半监督学习"], "answer": 0, "explain": "聚类不使用标签，属于无监督学习。" },
      { "question": "理想聚类的两个标准是什么？", "difficulty": "易", "options": ["簇内相似度低、簇间相似度高", "两者都高", "两者都低", "簇内相似度高、簇间相似度低"], "answer": 3, "explain": "好的聚类应使同一簇内样本尽量相似，不同簇之间尽量不相似。" },
      { "question": "聚类的外部指标需要什么？", "difficulty": "中", "options": ["只需要特征矩阵", "只需要簇数", "参考模型（如专家标注或公开基准）", "不需要任何参考"], "answer": 2, "explain": "外部指标需要与参考模型（如专家给定的簇划分）做比较。" },
      { "question": "闵可夫斯基距离在 p = 1、p = 2、p → ∞ 时分别对应什么？", "difficulty": "易", "options": ["汉明、欧氏、曼哈顿", "曼哈顿、欧氏、切比雪夫", "欧氏、曼哈顿、切比雪夫", "切比雪夫、欧氏、曼哈顿"], "answer": 1, "explain": "p = 1 曼哈顿，p = 2 欧氏，p → ∞ 切比雪夫。" },
      { "question": "K-means 每轮迭代主要做哪两步？", "difficulty": "易", "options": ["按最近质心分配样本、把质心更新为簇内均值", "计算梯度、更新权重", "分裂节点、剪枝", "采样、投票"], "answer": 0, "explain": "K-means 交替执行样本分配与质心更新，直到质心不再变化。" },
      { "question": "K-means 的代价函数（畸变函数）衡量什么？", "difficulty": "中", "options": ["簇间距离之和", "标签误差", "信息熵", "每个样本到其所属簇质心的距离平方和"], "answer": 3, "explain": "畸变函数 J = (1/m)∑||x^(i) - μ_{c^(i)}||²，衡量簇内平方误差。" },
      { "question": "轮廓系数的取值范围是什么？", "difficulty": "易", "options": ["[0, ∞)", "(-∞, ∞)", "[-1, 1]", "[0, 1]"], "answer": 2, "explain": "轮廓系数在 -1 到 +1 之间，越接近 +1 说明聚类效果越好。" },
      { "question": "肘部法则用于选择什么？", "difficulty": "易", "options": ["学习率", "簇数 K", "距离度量", "特征数量"], "answer": 1, "explain": "随着 K 增加，惯性下降由快转慢的拐点可作为选择 K 的经验参考。" }
    ],
    "judge": [
      { "question": "K-means 对初始化敏感，可能收敛到局部最优。", "difficulty": "易", "answer": true, "explain": "不同初始质心可能得到不同结果，通常多次随机初始化取惯性最小者。" },
      { "question": "K-means 单轮迭代的复杂度为 O(nKd)。", "difficulty": "中", "answer": true, "explain": "n 个样本、K 个簇、d 维特征，单轮复杂度 O(nKd)，总代价再乘迭代轮数。" },
      { "question": "惯性是每个样本与其最近质心的均方距离，越小越好。", "difficulty": "易", "answer": true, "explain": "惯性衡量簇内紧密程度，越小说明簇内越紧凑。" },
      { "question": "轮廓系数接近 +1 表示该样本可能被分配到了错误的簇。", "difficulty": "中", "answer": false, "explain": "接近 +1 表示样本很好地属于自身簇且远离其他簇；接近 -1 才可能分错。" },
      { "question": "K-means 要求每个样本属于且仅属于一个簇。", "difficulty": "易", "answer": true, "explain": "K-means 的划分要求所有样本被划分且各簇互不相交。" },
      { "question": "聚类既可以作为独立任务，也可以作为分类等任务的前驱过程。", "difficulty": "中", "answer": true, "explain": "聚类可用于发现数据结构，也可为其他学习任务提供初始分组。" }
    ],
    "fill": [
      { "question": "K-means 中簇中心的更新方式是取簇内样本的______。", "difficulty": "易", "answer": "均值（平均）", "explain": "质心移动到簇内样本的算术平均位置。" },
      { "question": "衡量样本到最近簇质心均方距离的指标称为______。", "difficulty": "中", "answer": "惯性（inertia）", "explain": "惯性越小簇内越紧凑。" },
      { "question": "K-惯性曲线由陡变缓的拐点称为______。", "difficulty": "中", "answer": "肘点（elbow）", "explain": "肘部法则据此选择 K。" }
    ]
  },
  "reduce": {
    "single": [
      { "question": "“维数灾难”在距离上的表现是什么？", "difficulty": "中", "options": ["任意两点距离趋于相等，最近邻与 SVM 判别力下降", "所有点距离变为 0", "维度越高距离越容易区分", "数据自动聚类"], "answer": 0, "explain": "高维空间中样本挤在角落，距离趋于相等，基于距离的方法判别力下降。" },
      { "question": "下列哪项不是降维的常见用途？", "difficulty": "易", "options": ["压缩", "去噪", "可视化", "提高图像分辨率"], "answer": 3, "explain": "降维可用于压缩、去噪、加速和可视化，不能提高图像分辨率。" },
      { "question": "SVD 把矩阵 A 分解为哪三个矩阵的乘积？", "difficulty": "易", "options": ["LU", "AᵀA", "UΣVᵀ", "QR"], "answer": 2, "explain": "奇异值分解 A = UΣVᵀ，U、V 为正交矩阵，Σ 为奇异值对角矩阵。" },
      { "question": "PCA 的第一步通常是什么？", "difficulty": "中", "options": ["把像素归一化到 [0,1]", "对特征做中心化（减均值）", "随机初始化参数", "计算梯度"], "answer": 1, "explain": "PCA 先做均值归一化，再计算协方差矩阵或对中心化数据做 SVD。" },
      { "question": "PCA 中主成分方向的含义是什么？", "difficulty": "中", "options": ["数据方差最大的方向，且彼此正交", "数据方差最小的方向", "类别之间的边界", "随机选取的方向"], "answer": 0, "explain": "第一主成分是方差最大的方向，后续主成分在与前面正交的方向中方差最大。" },
      { "question": "PCA 可以通过哪两种常见方式求解？", "difficulty": "中", "options": ["梯度下降或牛顿法", "交叉验证或自助法", "信息增益或基尼指数", "协方差矩阵特征值分解或中心化数据矩阵 SVD"], "answer": 3, "explain": "PCA 的实现路径是协方差矩阵特征值分解，或直接对中心化数据做 SVD。" },
      { "question": "第 m 个主成分的方差解释率 PVE 等于什么？", "difficulty": "中", "options": ["m / p", "λ_m / n", "λ_m / ∑λ_j", "λ_m / m"], "answer": 2, "explain": "PVE_m = λ_m / ∑λ_j，前 M 个 PVE 之和即累积方差解释率。" },
      { "question": "当特征量纲不同时，PCA 通常应该怎样处理？", "difficulty": "中", "options": ["直接取前两列", "标准化（再除以标准差）", "只中心化", "不做任何处理"], "answer": 1, "explain": "量纲不同时若不标准化，方差大的特征会独占第一主成分。" }
    ],
    "judge": [
      { "question": "降维通常会损失信息，属于有损压缩。", "difficulty": "易", "answer": true, "explain": "除特征选择外，坐标变换类降维都会丢弃信息，只能把损失控制在可接受范围内。" },
      { "question": "PCA 得到的主成分彼此不相关，且方差依次递减。", "difficulty": "易", "answer": true, "explain": "PCA 把原始指标转换为互不相关、方差递减的综合指标。" },
      { "question": "t-SNE 很适合展示局部邻域结构，但坐标轴不宜直接解释为原始特征。", "difficulty": "中", "answer": true, "explain": "t-SNE 将相似度转为概率分布，更擅长展示局部结构。" },
      { "question": "PCA 会保留所有原始特征，只是去掉冗余。", "difficulty": "中", "answer": false, "explain": "PCA 通过坐标变换得到原始特征的线性组合，而不是保留原始特征子集。" },
      { "question": "主成分的个数最多为 min(n-1, p)。", "difficulty": "中", "answer": true, "explain": "n 个样本、p 个变量时，主成分共有 min(n-1, p) 个，PVE 之和为 1。" },
      { "question": "累积方差解释率达到 90%~95% 是确定主成分数的一种常用准则。", "difficulty": "易", "answer": true, "explain": "实际中常取累积 PVE 足够大（如 95%）的维度，或结合碎石图判断。" }
    ],
    "fill": [
      { "question": "PCA 的中文名称是______分析。", "difficulty": "易", "answer": "主成分", "explain": "Principal Component Analysis。" },
      { "question": "SVD 中对角矩阵对角线上的元素称为______。", "difficulty": "易", "answer": "奇异值", "explain": "奇异值按从大到小排列。" },
      { "question": "标准化后使用相关矩阵做 PCA，Kaiser 准则保留特征值大于______的主成分。", "difficulty": "中", "answer": "1", "explain": "特征值大于 1 相当于解释方差超过一个原始变量。" }
    ]
  },
  "tree": {
    "single": [
      { "question": "决策树中每个内部节点代表什么？", "difficulty": "易", "options": ["一个属性上的判断", "一个类别标签", "一个损失值", "一个样本"], "answer": 0, "explain": "内部节点代表属性判断，分支代表判断结果，叶节点代表类别或数值。" },
      { "question": "ID3 使用什么准则选择划分属性？", "difficulty": "易", "options": ["信息增益比", "基尼指数", "均方误差", "信息增益"], "answer": 3, "explain": "ID3 选择信息增益最大的属性作为划分节点。" },
      { "question": "C4.5 使用什么准则选择划分属性？", "difficulty": "中", "options": ["基尼指数", "互信息", "信息增益比", "信息增益"], "answer": 2, "explain": "C4.5 使用信息增益比，缓解信息增益偏向多取值属性的问题。" },
      { "question": "CART 分类树使用什么准则选择划分属性？", "difficulty": "中", "options": ["信息熵", "基尼指数", "信息增益", "信息增益比"], "answer": 1, "explain": "CART 分类树使用基尼指数，回归树使用均方误差（MSE）。" },
      { "question": "决策树预剪枝和后剪枝的主要区别是什么？", "difficulty": "中", "options": ["预剪枝在生长过程中提前停止，后剪枝先生成完整树再回剪", "预剪枝一定更慢", "后剪枝不需要验证集", "两者完全等价"], "answer": 0, "explain": "预剪枝边生长边判断是否停止，后剪枝先生成完整树再自底向上剪枝。" },
      { "question": "随机森林的“双重随机性”指什么？", "difficulty": "中", "options": ["随机初始化 + 随机学习率", "随机剪枝 + 随机阈值", "随机深度 + 随机损失", "样本自助采样 + 节点分裂时随机选择特征子集"], "answer": 3, "explain": "随机森林在 Bagging 的样本随机基础上，再加入节点分裂的特征子集随机。" },
      { "question": "AdaBoost 的核心思想是什么？", "difficulty": "中", "options": ["拟合损失函数的负梯度", "训练元学习器学习组合方式", "后一轮弱学习器更关注前一轮分错的样本", "并行训练多棵深树"], "answer": 2, "explain": "AdaBoost 通过调整样本权重，让后续弱分类器聚焦于前一轮分错的难样本。" },
      { "question": "梯度提升树（GBDT）每一轮通常拟合什么？", "difficulty": "中", "options": ["信息增益", "当前损失函数的负梯度（平方损失下等价于残差）", "原始标签", "样本权重"], "answer": 1, "explain": "GBDT 用回归树拟合当前损失函数的负梯度，平方误差损失下等价于拟合残差。" }
    ],
    "judge": [
      { "question": "决策树不要求数据做特征缩放。", "difficulty": "易", "answer": true, "explain": "决策树按属性阈值划分，不受特征量纲影响。" },
      { "question": "决策树属于判别式模型，常被称为白盒模型。", "difficulty": "中", "answer": true, "explain": "决策树的规则可直接解释，属于白盒模型。" },
      { "question": "信息增益偏向取值较多的特征。", "difficulty": "易", "answer": true, "explain": "这是 ID3 的缺点之一，C4.5 用信息增益比来缓解。" },
      { "question": "CART 总是生成二叉树，且同一特征可以在不同层级被重复使用。", "difficulty": "中", "answer": true, "explain": "CART 每次二分，且与 ID3/C4.5 不同，特征可在不同层级重复使用。" },
      { "question": "Bagging 采用有放回采样，未采样的样本称为袋外（OOB）样本。", "difficulty": "中", "answer": true, "explain": "每个预测器约有 36.8% 的样本未被采到，可用于无需验证集的评估。" },
      { "question": "随机森林主要通过降低偏差来提升性能。", "difficulty": "中", "answer": false, "explain": "随机森林通过降低树间相关性来降低方差，偏差通常略高。" }
    ],
    "fill": [
      { "question": "ID3 中度量样本集合纯度的指标是信息______。", "difficulty": "易", "answer": "熵", "explain": "信息熵越小表示纯度越高。" },
      { "question": "CART 分类树使用的划分准则是______指数。", "difficulty": "易", "answer": "基尼（Gini）", "explain": "基尼值越小纯度越高。" },
      { "question": "先训练基模型、再用元学习器学习组合方式的集成方法叫______。", "difficulty": "中", "answer": "堆叠（Stacking）", "explain": "元特征需用 out-of-fold 预测构造。" }
    ]
  },
  "bayes": {
    "single": [
      { "question": "贝叶斯定理 P(A|B) 等于什么？", "difficulty": "易", "options": ["P(B|A)P(A)/P(B)", "P(A)P(B)", "P(B|A)P(B)/P(A)", "P(A|B)P(B)"], "answer": 0, "explain": "贝叶斯定理：P(A|B) = P(B|A)P(A)/P(B)。" },
      { "question": "贝叶斯公式中 P(A) 和 P(A|B) 分别称为什么？", "difficulty": "易", "options": ["后验、先验", "似然、证据", "证据、似然", "先验、后验"], "answer": 3, "explain": "P(A) 是先验，P(A|B) 是后验，P(B|A) 是似然，P(B) 是边际似然/证据。" },
      { "question": "朴素贝叶斯的基本假设是什么？", "difficulty": "易", "options": ["类别均匀分布", "特征必须连续", "给定类别后各属性条件独立", "各属性完全相关"], "answer": 2, "explain": "朴素贝叶斯假定属性相互独立，从而大幅减少需要估计的条件概率数量。" },
      { "question": "朴素贝叶斯中 P(c|x) 正比于什么？", "difficulty": "中", "options": ["P(x)/P(c)", "P(c)∏P(x_i|c)", "P(c)P(x)", "∏P(c|x_i)"], "answer": 1, "explain": "由于 P(x) 对所有类别相同，分类时只需比较 P(c)∏P(x_i|c)。" },
      { "question": "拉普拉斯修正的作用是什么？", "difficulty": "中", "options": ["避免某个条件概率为 0 导致连乘结果归零", "提高学习率", "减少特征数量", "实现降维"], "answer": 0, "explain": "分子加 1 使条件概率恒大于 0，避免连乘被单项归零。" },
      { "question": "极大似然估计（MLE）在样本很少时容易怎样？", "difficulty": "中", "options": ["过度平滑", "无法计算", "与数据完全无关", "给出极端估计（如概率 1 或 0）"], "answer": 3, "explain": "例如抛 3 次全是正面，MLE 会给出 p=1，因此需要先验或平滑。" },
      { "question": "最大后验估计（MAP）与 MLE 的区别是什么？", "difficulty": "中", "options": ["MLE 使用先验", "两者完全相同", "MAP 在似然之外乘上参数先验", "MAP 不使用数据"], "answer": 2, "explain": "MAP 最大化 P(D|θ)P(θ)，先验起正则作用；先验均匀时退化为 MLE。" },
      { "question": "连续特征的朴素贝叶斯通常使用哪种分布假设？", "difficulty": "中", "options": ["均匀分布", "高斯分布 GaussianNB", "多项式分布 MultinomialNB", "伯努利分布 BernoulliNB"], "answer": 1, "explain": "连续特征常用 GaussianNB，假设每个类别下每个特征服从高斯分布。" }
    ],
    "judge": [
      { "question": "判别式模型直接学习 P(y|x) 或决策边界。", "difficulty": "易", "answer": true, "explain": "判别式模型直接学决策函数或条件概率，不描述样本如何生成。" },
      { "question": "生成式模型学习联合分布 P(x,y)，可以用于生成新样本。", "difficulty": "易", "answer": true, "explain": "生成式模型先学联合分布，再由贝叶斯定理推出后验，也能采样生成样本。" },
      { "question": "由生成模型可以得到判别模型，但反过来不行。", "difficulty": "中", "answer": true, "explain": "课程明确给出这一结论。" },
      { "question": "拉普拉斯修正后条件概率仍可能为 0。", "difficulty": "中", "answer": false, "explain": "修正后分子至少为 1，条件概率恒大于 0。" },
      { "question": "当属性之间存在强相关时，朴素贝叶斯的分类性能可能下降。", "difficulty": "中", "answer": true, "explain": "条件独立性假设很强，属性强相关时假设不成立，性能可能下降。" },
      { "question": "二值属性（例如词是否出现）更适合使用 BernoulliNB。", "difficulty": "中", "answer": true, "explain": "BernoulliNB 对未出现的词也贡献 (1-p) 因子，适合二值特征。" }
    ],
    "fill": [
      { "question": "贝叶斯公式中的 P(A) 称为______。", "difficulty": "易", "answer": "先验（先验概率）", "explain": "P(A|B) 则称为后验。" },
      { "question": "朴素贝叶斯为避免零概率问题常采用______修正。", "difficulty": "易", "answer": "拉普拉斯", "explain": "分子加 1、分母补类别数或取值数。" },
      { "question": "文本分类中词频特征常使用______NB。", "difficulty": "中", "answer": "Multinomial（多项式）", "explain": "词频、词袋特征对应 MultinomialNB。" }
    ]
  },
  "face": {
    "single": [
      { "question": "Haar 级联能够实时检测的关键设计不包括下列哪一项？", "difficulty": "中", "options": ["反向传播训练深度网络", "积分图", "AdaBoost 选特征", "由粗到细的级联结构"], "answer": 0, "explain": "Haar 级联依靠积分图、AdaBoost 选特征和级联快速排除，不涉及深度网络反向传播。" },
      { "question": "积分图在 Haar 特征计算中的作用是什么？", "difficulty": "中", "options": ["提取人脸关键点", "做颜色空间转换", "训练分类器", "使任意矩形像素和可用四次查表在 O(1) 内算出"], "answer": 3, "explain": "积分图先做一次前缀和，此后任意矩形和只需四次查表相减，与矩形大小无关。" },
      { "question": "detectMultiScale 的 scaleFactor 参数控制什么？", "difficulty": "中", "options": ["最小检测窗口", "分类阈值", "图像金字塔每层的缩放比例", "最少邻居数"], "answer": 2, "explain": "scaleFactor 决定金字塔每层放大多少倍，调大更快但小脸可能漏检。" },
      { "question": "detectMultiScale 的 minNeighbors 调大通常会导致什么？", "difficulty": "中", "options": ["对结果没有影响", "误检减少，但弱响应的人脸可能被漏掉", "误检增加", "检测速度变慢"], "answer": 1, "explain": "minNeighbors 要求更多邻居同意才保留候选框，调大压误检但可能漏掉弱响应人脸。" },
      { "question": "下列哪种人脸识别器基于 PCA？", "difficulty": "中", "options": ["Eigenfaces", "Fisherfaces", "LBPH", "Haar"], "answer": 0, "explain": "Eigenfaces 用 PCA 求特征脸并投影，Fisherfaces 用 LDA，LBPH 用局部纹理直方图。" },
      { "question": "Fisherfaces 基于什么方法？", "difficulty": "中", "options": ["PCA", "LBP 直方图", "HOG", "LDA（线性判别分析）"], "answer": 3, "explain": "Fisherfaces 用 LDA 求使类内紧、类间松的投影方向。" },
      { "question": "LBPH 的主要优势是什么？", "difficulty": "中", "options": ["不需要任何参数", "能直接检测人脸", "对光照变化鲁棒，并支持增量学习", "对姿态完全免疫"], "answer": 2, "explain": "LBPH 基于局部纹理直方图，对光照鲁棒、支持增量学习，但依赖对齐与统一尺度。" },
      { "question": "dlib 的 shape_predictor 默认提供多少个人脸关键点？", "difficulty": "易", "options": ["256", "68", "5", "128"], "answer": 1, "explain": "dlib 的 68 点模型输出 68 个关键点，覆盖眼、眉、鼻、嘴和脸部轮廓。" }
    ],
    "judge": [
      { "question": "Haar 级联对侧脸和遮挡的检测效果较差，并且对光照变化敏感。", "difficulty": "易", "answer": true, "explain": "这是 Haar 级联的主要局限，可用预处理或 dlib 关键点等改进。" },
      { "question": "LBP 级联与 Haar 级联同属级联分类器，只是使用的特征不同。", "difficulty": "中", "answer": true, "explain": "LBP 级联看局部二值模式纹理，Haar 看黑白矩形灰度差。" },
      { "question": "HOG 加线性 SVM 的行人检测属于级联分类器。", "difficulty": "中", "answer": false, "explain": "HOG+SVM 没有级联结构，每个窗口都要完整计算后再打分。" },
      { "question": "OpenCV 人脸识别器的 confidence 是距离，越小越像，且不同识别器之间不可横向比较。", "difficulty": "中", "answer": true, "explain": "confidence 是距离而非概率，不同识别器的定义不同，不能直接比较数值。" },
      { "question": "dlib 的 get_face_chips 可按 5 个基准点做仿射对齐，默认输出 150×150。", "difficulty": "中", "answer": true, "explain": "get_face_chips 用 5 个基准点做仿射变换，把人脸对齐裁剪到统一尺寸。" },
      { "question": "dlib 按 BGR 解释图像，而 OpenCV 默认按 RGB 解释图像。", "difficulty": "中", "answer": false, "explain": "OpenCV 默认 BGR，dlib 按 RGB 解释，传入前需要转换通道顺序。" }
    ],
    "fill": [
      { "question": "Haar 级联检测人脸的 OpenCV 方法是 detect______。", "difficulty": "易", "answer": "MultiScale", "explain": "detectMultiScale 返回人脸框列表。" },
      { "question": "dlib 中用于 68 点关键点定位的接口是______。", "difficulty": "中", "answer": "shape_predictor", "explain": "需要加载 shape_predictor_68_face_landmarks.dat。" },
      { "question": "基于分块 LBP 直方图的人脸识别器是______。", "difficulty": "易", "answer": "LBPH", "explain": "LBPH 不投影，直接统计局部纹理分布。" }
    ]
  },
  "tracking": {
    "single": [
      { "question": "目标跟踪相比目标检测多了什么？", "difficulty": "易", "options": ["维持目标身份，在时间上把同一目标串成轨迹", "只输出类别", "不需要任何观测", "只处理单帧图像"], "answer": 0, "explain": "检测逐帧独立给出位置，跟踪则维持身份并形成连续轨迹。" },
      { "question": "多目标跟踪的核心问题是什么？", "difficulty": "中", "options": ["图像去噪", "特征降维", "阈值选择", "数据关联"], "answer": 3, "explain": "多目标跟踪要把当前帧检测框与已有轨迹对应起来，即数据关联。" },
      { "question": "常增益滤波中，“当前估计 = 预测 + 增益 × ？”", "difficulty": "易", "options": ["状态", "时间", "新息", "噪声"], "answer": 2, "explain": "状态更新方程：当前估计 = 预测 + 增益 × 新息，新息是量测与预测之差。" },
      { "question": "α-β 滤波中 α 和 β 分别修正什么？", "difficulty": "中", "options": ["加速度、位置", "位置、速度", "速度、位置", "位置、加速度"], "answer": 1, "explain": "α 修正位置，β 修正速度，两者用同一个新息同时修正。" },
      { "question": "卡尔曼增益 K_k 的含义是什么？", "difficulty": "中", "options": ["量测权重，由预测不确定性与量测不确定性共同决定", "固定常数", "学习率", "过程噪声方差"], "answer": 0, "explain": "K_k = p_{k|k-1} / (p_{k|k-1} + r_k)，表示对量测的采纳占比。" },
      { "question": "当量测不确定性很高、预测不确定性很低时，卡尔曼增益 K_k 趋向什么？", "difficulty": "中", "options": ["1", "无穷大", "-1", "0"], "answer": 3, "explain": "此时更相信预测、不相信量测，K_k 趋近 0。" },
      { "question": "卡尔曼滤波相比 α-β 滤波的核心改进是什么？", "difficulty": "中", "options": ["只能处理静态系统", "不需要状态方程", "增益随协方差自适应变化", "不需要量测"], "answer": 2, "explain": "卡尔曼滤波利用协方差外推与更新，让增益随不确定性自适应变化。" },
      { "question": "卡尔曼滤波的协方差更新方程 p_k 等于什么？", "difficulty": "中", "options": ["r_k", "(1 - K_k)p_{k|k-1}", "K_k p_{k|k-1}", "p_{k|k-1} + r_k"], "answer": 1, "explain": "协方差更新方程 p_k = (1 - K_k)p_{k|k-1}，表示融合后不确定性下降。" }
    ],
    "judge": [
      { "question": "卡尔曼滤波每一步只依赖上一步结果，不需要保存全部历史数据，适合实时跟踪。", "difficulty": "易", "answer": true, "explain": "卡尔曼滤波是递归估计器，计算量小。" },
      { "question": "匀速模型下，α-β 滤波用同一个新息同时修正位置与速度。", "difficulty": "中", "answer": true, "explain": "α 修正位置，β 修正速度，二者共享同一个新息。" },
      { "question": "量测不确定性越高，估计不确定性收敛越慢。", "difficulty": "中", "answer": true, "explain": "量测不确定性高时增益小，估计不确定性下降得慢。" },
      { "question": "当运动模型为匀速且噪声为平稳高斯白噪声时，卡尔曼增益会收敛为常数，退化为 α-β 滤波。", "difficulty": "中", "answer": true, "explain": "高斯分布的乘积仍是高斯分布，平稳条件下增益趋于常数。" },
      { "question": "光流、均值迁移、背景减除、检测加滤波预测都是常见的跟踪思路。", "difficulty": "易", "answer": true, "explain": "课程列举了这几类常用跟踪思路，其中检测加滤波预测是工业界主流框架。" },
      { "question": "卡尔曼滤波中的新息是量测值与预测值之差。", "difficulty": "易", "answer": true, "explain": "新息 y_k = z_k - x̂_{k|k-1}，反映量测带来的新信息。" }
    ],
    "fill": [
      { "question": "常增益滤波中，当前估计 = 预测 + 增益 × ______。", "difficulty": "易", "answer": "新息（innovation）", "explain": "新息是量测与预测的残差。" },
      { "question": "卡尔曼增益 K_k = p_{k|k-1} / (p_{k|k-1} + ______)。", "difficulty": "中", "answer": "r_k（量测方差）", "explain": "增益由预测不确定性与量测不确定性共同决定。" },
      { "question": "α-β 滤波又称______滤波。", "difficulty": "中", "answer": "g-h", "explain": "α、β 为常数增益。" }
    ]
  },
  "calcQuestions": [
    { "question": "一幅灰度图像大小为 640×480，每个像素用 8 bit 表示。试计算该图像共有多少个像素，以及未压缩存储时约占多少字节。", "difficulty": "中", "answer": "像素总数为 $640×480=307200$。\n每个像素 8 bit，即 1 byte。\n因此未压缩存储大小为 $307200×1=307200$ 字节，约为 300 KB。", "prompt": "图像像素数与存储量计算" },
    { "question": "给定两个目标检测框的交集面积为 40，预测框面积为 100，真实框面积为 80。试计算它们的 IoU。", "difficulty": "中", "answer": "并集面积为 $100+80-40=140$。\nIoU 为交集面积除以并集面积：$\\mathrm{IoU}=\\frac{40}{140}=\\frac{2}{7}\\approx 0.286$。", "prompt": "目标检测 IoU 计算" },
    { "question": "某二分类视觉模型在测试集中 TP=80，FP=20，FN=10，TN=90。试计算 Precision、Recall 和 Accuracy。", "difficulty": "难", "answer": "Precision：$\\frac{TP}{TP+FP}=\\frac{80}{80+20}=0.8$。\nRecall：$\\frac{TP}{TP+FN}=\\frac{80}{80+10}\\approx 0.889$。\nAccuracy：$\\frac{TP+TN}{TP+FP+FN+TN}=\\frac{80+90}{80+20+10+90}=0.85$。", "prompt": "分类评价指标计算" },
    { "question": "对一幅单通道图像做 3×3 卷积。某位置邻域为 $\\begin{bmatrix}1&2&1\\\\0&1&0\\\\2&1&2\\end{bmatrix}$，卷积核为 $\\begin{bmatrix}1&0&-1\\\\1&0&-1\\\\1&0&-1\\end{bmatrix}$。忽略卷积核翻转，试计算该位置输出值。", "difficulty": "难", "answer": "按对应位置相乘再求和：\n$1×1+2×0+1×(-1)+0×1+1×0+0×(-1)+2×1+1×0+2×(-1)$\n$=1+0-1+0+0+0+2+0-2=0$。\n因此该位置输出值为 0。", "prompt": "二维卷积计算" },
    { "question": "一幅 1024×768 的 24 位 RGB 彩色图像，未压缩时占用多少字节？合多少 MiB？", "difficulty": "中", "answer": "每个像素 24 bit = 3 byte。\n像素数为 1024×768 = 786432。\n存储量为 786432×3 = 2359296 字节。\n换算为 MiB：2359296 ÷ 1048576 = 2.25 MiB。", "prompt": "彩色图像存储量计算" },
    { "question": "一幅 4×4 的灰度图像，灰度级 0、1、2、3 的像素数分别为 2、6、6、2。若做直方图均衡化并映射到 0~255，求各灰度级的新值（四舍五入）。", "difficulty": "难", "answer": "总像素数为 16。\n累积分布 CDF：\n灰度 0：2/16 = 0.125；\n灰度 1：(2+6)/16 = 8/16 = 0.5；\n灰度 2：(2+6+6)/16 = 14/16 = 0.875；\n灰度 3：16/16 = 1。\n按 s = round(CDF × 255) 映射：\n0 → 32，1 → 128，2 → 223，3 → 255。", "prompt": "直方图均衡化计算" },
    { "question": "输入特征图尺寸为 32×32，卷积核 3×3，步幅 stride=1，padding=1；随后接步幅为 2 的 2×2 最大池化（无 padding）。求卷积层和池化层的输出尺寸。", "difficulty": "中", "answer": "卷积输出尺寸：(32 + 2×1 - 3) ÷ 1 + 1 = 32，故为 32×32。\n最大池化输出尺寸：(32 - 2) ÷ 2 + 1 = 16，故为 16×16。\n若卷积不加 padding，则输出为 (32-3)÷1+1 = 30×30；可见 padding 用于保持边界尺寸。", "prompt": "卷积与池化输出尺寸计算" },
    { "question": "对 3×3 邻域 [[10,12,11],[200,13,14],[15,16,17]] 分别做 3×3 均值滤波和中值滤波，求中心像素输出。", "difficulty": "中", "answer": "均值滤波：所有像素之和为 10+12+11+200+13+14+15+16+17 = 308，输出 308 ÷ 9 ≈ 34.2。\n中值滤波：排序得 10, 11, 12, 13, 14, 15, 16, 17, 200，中位数为第 5 个值 13。\n可见中值滤波能抑制孤立的极端亮/暗点，而均值滤波会把它扩散到邻域。", "prompt": "均值与中值滤波计算" },
    { "question": "用 Sobel 算子计算下列 3×3 邻域中心像素的梯度幅值和方向（Gx 为右列减左列，Gy 为下行减上行）：[[10,10,10],[10,100,100],[10,100,100]]。", "difficulty": "难", "answer": "右列之和为 10+100+100 = 210，左列之和为 10+10+10 = 30，故 Gx = 180。\n下行之和为 10+100+100 = 210，上行之和为 10+10+10 = 30，故 Gy = 180。\n梯度幅值 = √(180² + 180²) = 180√2 ≈ 254.6。\n梯度方向 = arctan(Gy/Gx) = arctan(1) = 45°。", "prompt": "Sobel 梯度幅值与方向计算" },
    { "question": "某检测器在测试集上 TP=45，FP=15，FN=30。求 Precision、Recall 和 F1 值。", "difficulty": "中", "answer": "Precision = 45 ÷ (45+15) = 0.75。\nRecall = 45 ÷ (45+30) = 0.6。\nF1 = 2×P×R ÷ (P+R) = 2×0.75×0.6 ÷ 1.35 ≈ 0.667。\nF1 是精确率与召回率的调和平均，偏向两者中较小的一个。", "prompt": "F1 值计算" },
    { "question": "三分类任务的混淆矩阵（行表示预测类别、列表示真实类别）为 [[50,5,5],[4,40,6],[3,2,45]]。求总体准确率以及第 3 类的召回率。", "difficulty": "难", "answer": "样本总数 = 50+5+5+4+40+6+3+2+45 = 160。\n预测正确的样本数 = 对角线之和 = 50+40+45 = 135。\nAccuracy = 135 ÷ 160 = 0.84375。\n第 3 类真实样本数为第 3 列之和 = 5+6+45 = 56，其中正确预测 45 个，故第 3 类 Recall = 45 ÷ 56 ≈ 0.8036。", "prompt": "混淆矩阵与召回率计算" },
    { "question": "给定仿射矩阵 M = [[2, 0, 10], [0, 2, 20]]（2×3），求点 (x, y) = (3, 4) 经该矩阵变换后的坐标。", "difficulty": "中", "answer": "仿射变换用齐次坐标计算：\n[x'; y'] = [[2, 0, 10], [0, 2, 20]] × [3; 4; 1]。\nx' = 2×3 + 0×4 + 10 = 16；\ny' = 0×3 + 2×4 + 20 = 28。\n因此变换后坐标为 (16, 28)。", "prompt": "仿射变换坐标计算" },
    { "question": "把一幅 4×4 图像用最近邻插值放大到 8×8（放大倍数 2）。求目标图像像素 (x′=5, y′=3) 对应的源图像坐标。", "difficulty": "中", "answer": "最近邻插值按源坐标 = 目标坐标 ÷ 缩放倍数取整：\nx = floor(5 ÷ 2) = 2，y = floor(3 ÷ 2) = 1。\n因此对应源图像坐标 (2, 1)，其灰度直接复制到目标位置。", "prompt": "最近邻插值坐标计算" },
    { "question": "输入特征图为 32×32×3，使用 16 个 3×3 卷积核，padding=1，stride=1（每个卷积核带 1 个偏置）。求卷积层输出尺寸和可训练参数总数。", "difficulty": "难", "answer": "输出空间尺寸：(32 + 2×1 - 3) ÷ 1 + 1 = 32，通道数等于卷积核个数 16，故输出为 32×32×16。\n单个卷积核参数数 = 3×3×3 + 1 = 28。\n总参数数 = 16×28 = 448。\n可见权重共享使参数量远小于同规模全连接层。", "prompt": "卷积层输出与参数量计算" },
    { "question": "三个 3×3、步幅为 1 的卷积层依次堆叠（不计偏置，按单通道计算）。求堆叠后的感受野，并比较它与单个 7×7 卷积的参数量。", "difficulty": "中", "answer": "感受野递推：r0 = 1，每层增加 k-1，故 r = 1 + (3-1) + (3-1) + (3-1) = 7。\n三个 3×3 卷积参数量为 3×9 = 27；单个 7×7 卷积为 49。\n两者感受野相同，但堆叠小核参数更少，且非线性更多。", "prompt": "感受野与参数量计算" },
    { "question": "对灰度图像做线性灰度拉伸，把原灰度范围 [40, 160] 映射到 [0, 255]。原灰度值为 100 的像素输出是多少（四舍五入）？", "difficulty": "中", "answer": "线性映射公式：g = (f - 40) ÷ (160 - 40) × 255。\n代入 f = 100：g = (100 - 40) ÷ 120 × 255 = 60 ÷ 120 × 255 = 127.5。\n四舍五入后输出 128。\n低于 40 的像素被截为 0，高于 160 的像素被截为 255。", "prompt": "线性灰度拉伸计算" },
    { "question": "某类共有 3 个真值框，模型按置信度降序给出 4 个预测框，与真值的 IoU 依次为 0.8、0.1、0.6、0.9，IoU 阈值取 0.5。求该类 AP（按矩形法计算曲线下面积）。", "difficulty": "难", "answer": "按 IoU 阈值判定：第 1、3、4 个为 TP，第 2 个为 FP。\n逐个累计得到 (R, P)：(1/3, 1.00)、(1/3, 0.50)、(2/3, 0.67)、(1.00, 0.75)。\n对每个召回率取当前及之后最大精确率，插值 PR 曲线为 (0.33, 1.00) → (0.67, 0.75) → (1.00, 0.75)。\nAP = 1.00×1/3 + 0.75×1/3 + 0.75×1/3 ≈ 0.833。", "prompt": "AP 计算" },
    { "question": "用双线性插值求 2×2 图像中坐标 (0.5, 0.25) 处的灰度值。已知 (0,0)=10，(1,0)=20，(0,1)=30，(1,1)=40。", "difficulty": "中", "answer": "双线性插值公式：f(x,y) = f(0,0)(1-x)(1-y) + f(1,0)x(1-y) + f(0,1)(1-x)y + f(1,1)xy。\n代入 x=0.5、y=0.25：\n10×0.5×0.75 = 3.75；20×0.5×0.75 = 7.5；30×0.5×0.25 = 3.75；40×0.5×0.25 = 5。\n总和为 3.75+7.5+3.75+5 = 20，故该点灰度值为 20。", "prompt": "双线性插值计算" },
    { "question": "3×3 高斯卷积核的未归一化形式为 [[1,2,1],[2,4,2],[1,2,1]]。求归一化后的核，并计算它在 3×3 图像块 [[10,20,10],[20,30,20],[10,20,10]] 中心的输出。", "difficulty": "中", "answer": "核元素总和为 1+2+1+2+4+2+1+2+1 = 16，归一化核为 [[1/16,2/16,1/16],[2/16,4/16,2/16],[1/16,2/16,1/16]]。\n逐点相乘求和：10×1 + 20×2 + 10×1 + 20×2 + 30×4 + 20×2 + 10×1 + 20×2 + 10×1 = 300。\n输出为 300 ÷ 16 = 18.75。\n中心原值为 30，滤波后被邻域的较低灰度拉低，体现了高斯滤波的平滑作用。", "prompt": "高斯卷积核与滤波计算" },
    { "question": "一幅灰度图像只有 0、1、2 三个灰度级，像素数分别为 2、4、2（共 8 个像素）。若阈值取 1，把灰度 ≤1 归为背景、>1 归为前景，求两类的均值、方差以及类内方差的加权和 $\\sigma_w^2$。", "difficulty": "难", "answer": "背景包含灰度 0（2 个）和 1（4 个），共 6 个像素，q1 = 6/8 = 0.75；\n均值 μ1 = (0×2 + 1×4)/6 = 2/3；\n方差 σ1² = [2×(0-2/3)² + 4×(1-2/3)²]/6 = (8/9 + 4/9)/6 = 2/9。\n前景只有灰度 2（2 个像素），q2 = 0.25，μ2 = 2，σ2² = 0。\n类内方差加权和 σw² = q1σ1² + q2σ2² = 0.75×2/9 + 0 = 1/6 ≈ 0.167。\nOtsu 方法正是遍历阈值、选择使该加权和最小的阈值。", "prompt": "Otsu 类内方差计算" },
    { "question": "二维样本点为 (1,1)、(2,1)、(4,4)、(5,4)，初始质心 μ1=(1,1)、μ2=(4,4)。求完成一轮 K-means（先分配、再更新质心）后的两个质心。", "difficulty": "中", "answer": "分配：\n(1,1) 到 μ1 距离 0，归入簇 1；\n(2,1) 到 μ1 距离 1，到 μ2 距离 √18≈4.24，归入簇 1；\n(4,4) 到 μ2 距离 0，归入簇 2；\n(5,4) 到 μ2 距离 1，归入簇 2。\n更新：\nμ1 = ((1+2)/2, (1+1)/2) = (1.5, 1)；\nμ2 = ((4+5)/2, (4+4)/2) = (4.5, 4)。", "prompt": "K-means 一轮迭代计算" },
    { "question": "三分类模型对某样本给出得分 s = (2, 1, 0)，求 Softmax 输出的概率分布（保留三位小数）。", "difficulty": "中", "answer": "先取指数：e² ≈ 7.389，e¹ ≈ 2.718，e⁰ = 1；\n指数和为 7.389 + 2.718 + 1 = 11.107；\n各类概率：p1 = 7.389/11.107 ≈ 0.665，p2 = 2.718/11.107 ≈ 0.245，p3 = 1/11.107 ≈ 0.090。\n三者之和为 1，概率最大的为第 1 类。", "prompt": "Softmax 概率计算" },
    { "question": "某时刻卡尔曼滤波的位置预测方差 p_{k|k-1} = 4，量测方差 r_k = 1。求卡尔曼增益 K_k 以及融合后的估计方差 p_k。", "difficulty": "中", "answer": "卡尔曼增益 K_k = p_{k|k-1} / (p_{k|k-1} + r_k) = 4 / (4 + 1) = 0.8；\n估计方差 p_k = (1 - K_k) · p_{k|k-1} = (1 - 0.8) × 4 = 0.8。\n可见融合后不确定性从 4 降到 0.8；量测越可靠（r_k 越小），增益越大，越相信量测。", "prompt": "卡尔曼增益与协方差更新计算" },
    { "question": "PCA 中协方差矩阵的特征值为 4、2、1、1。求前两个主成分各自的方差解释率，以及前两个主成分的累积方差解释率。", "difficulty": "易", "answer": "特征值总和为 4 + 2 + 1 + 1 = 8。\n第一主成分方差解释率 PVE1 = 4/8 = 0.5；\n第二主成分方差解释率 PVE2 = 2/8 = 0.25；\n前两个主成分的累积方差解释率为 0.5 + 0.25 = 0.75，即保留了 75% 的总方差。", "prompt": "PCA 方差解释率计算" }
  ],
  "combined": [
    { "question": "请简述一个传统计算机视觉处理流程", "difficulty": "难", "answer": "【传统视觉流程】\n1. 图像采集：通过相机或数据集获取图像；\n2. 预处理：灰度化、滤波去噪、归一化或直方图均衡化等；\n3. 特征提取：提取边缘、角点、颜色直方图、HOG 等特征；\n4. 特征匹配或建模：根据任务进行匹配、分类、检测或几何估计；\n5. 后处理与评估：使用阈值、形态学、RANSAC 或 IoU、混淆矩阵等评价指标得到最终结果。" },
    { "question": "请简述 Canny 边缘检测的主要步骤", "difficulty": "难", "answer": "【Canny 边缘检测】\n1. 使用高斯滤波平滑图像，降低噪声；\n2. 计算图像梯度幅值和方向；\n3. 进行非极大值抑制，细化边缘；\n4. 使用双阈值区分强边缘、弱边缘和非边缘；\n5. 通过边缘连接保留与强边缘相连的弱边缘。" },
    { "question": "请比较图像分类、目标检测和图像分割的区别", "difficulty": "难", "answer": "【三类任务区别】\n1. 图像分类：判断整张图像属于哪个类别，输出通常是类别标签；\n2. 目标检测：判断图像中有哪些目标，并给出类别和边界框；\n3. 图像分割：对每个像素分配类别标签，输出更细粒度的空间掩码；\n4. 推理时三者前段流程相同，差别在输出张量形状与后处理。" },
    { "question": "请简述卷积神经网络适合图像任务的原因", "difficulty": "难", "answer": "【CNN 适合图像的原因】\n1. 局部连接能利用图像局部邻域结构；\n2. 权重共享减少参数量，提高计算效率；\n3. 多层卷积可以从边缘、纹理逐步学习到语义特征；\n4. 池化或步幅卷积能降低空间尺寸并增强一定平移鲁棒性；\n5. 端到端训练减少手工设计特征的依赖。" },
    { "question": "请简述模板匹配的基本思想、常用匹配方法及局限性", "difficulty": "难", "answer": "【模板匹配】\n1. 基本思想：在较大图像上滑动模板图像，将模板像素与对应位置像素比较，在响应图中寻找最佳匹配位置；\n2. 常用方法：TM_SQDIFF 值越小越好；TM_CCORR、TM_CCOEFF 值越大越好；TM_CCOEFF_NORMED 常用，且更能削弱整体亮度偏移的影响；\n3. 结果定位：单目标用 minMaxLoc 找全局最佳位置，多目标在响应图上设阈值提取所有超过阈值的位置；\n4. 局限性：依赖像素分布直接比较，对尺度、旋转、光照、遮挡与形变较敏感。" },
    { "question": "请简述目标检测中 IoU 的含义和作用", "difficulty": "难", "answer": "【IoU 含义与作用】\n1. IoU 是交并比，等于两个区域交集面积除以并集面积；\n2. 在目标检测中常用于衡量预测框与真实框的重叠程度；\n3. IoU 越接近 1，说明位置预测越准确；\n4. 评估时常设置 IoU 阈值判断预测框是否为正确检测；\n5. IoU 也是 mAP 等检测指标计算的重要基础。" },
    { "question": "请简述形态学腐蚀、膨胀、开运算和闭运算的作用", "difficulty": "难", "answer": "【形态学操作】\n1. 腐蚀：收缩前景区域，可去除小前景噪声；\n2. 膨胀：扩张前景区域，可连接断裂区域或填补小空洞；\n3. 开运算：先腐蚀后膨胀，常用于去除小噪声并保持主体形状；\n4. 闭运算：先膨胀后腐蚀，常用于填补小孔洞和连接近邻区域；\n5. 操作效果受结构元素形状和大小影响。" },
    { "question": "请简述特征匹配和 RANSAC 在图像拼接中的作用", "difficulty": "难", "answer": "【图像拼接中的作用】\n1. 关键点检测：在两幅图像中找到稳定局部点；\n2. 描述子提取：用向量或二进制串描述关键点邻域；\n3. 特征匹配：根据描述子距离找到候选对应点；\n4. RANSAC：剔除错误匹配，鲁棒估计单应矩阵；\n5. 图像变换与融合：按估计几何关系对齐图像并融合。" },
    { "question": "请简述直方图均衡化的步骤与作用，以及自适应均衡化（CLAHE）的思路", "difficulty": "难", "answer": "【直方图均衡化与 CLAHE】\n1. 作用：把原始图像的灰度级均匀映射到整个灰度级范围内，提高对比度；\n2. 步骤：计算统计直方图 → 计算累加直方图 → 对累加直方图做区间转换；\n3. OpenCV 用 equalizeHist() 实现直方图均衡化；\n4. CLAHE 先把图像划分为不重叠区域块分别均衡化，并用 clipLimit 裁剪超过限制的直方图 bin，再把裁剪部分均匀分布到其他 bin，以限制对比度、避免放大噪声。" },
    { "question": "请比较固定阈值、Otsu 阈值和自适应阈值分割的适用场景", "difficulty": "难", "answer": "【三种阈值方法比较】\n1. 固定阈值：实现最简单，适合光照均匀、目标与背景灰度差异稳定的图像；\n2. Otsu 法：遍历所有可能阈值，找到使类内方差最小的全局阈值，适合双峰直方图、整体光照均匀的图像；\n3. 自适应阈值：按局部邻域计算阈值，适合光照不均、阴影明显的图像；\n4. 选择时先观察图像亮度分布是否均匀、目标与背景灰度差是否明显。" },
    { "question": "请简述训练视觉模型时过拟合的表现与常见缓解方法", "difficulty": "难", "answer": "【过拟合及缓解】\n1. 表现：训练误差小、泛化误差大；学习曲线上训练集表现好而验证集差且间距大；\n2. 数据与特征：增加训练样本、做特征选择或降维，减少无用特征；\n3. 模型层面：加入 L1/L2 正则化、使用 Dropout、减小模型容量；\n4. 训练策略：使用早停，用交叉验证选择超参数；\n5. 评估：用验证集监控训练过程，不能用测试集调参。" },
    { "question": "请比较 FCN 语义分割与 Mask R-CNN 实例分割在输出与后处理上的差异", "difficulty": "难", "answer": "【语义分割与实例分割】\n1. FCN 语义分割输出 1×21×H×W 的逐像素类别分数，对每个像素取 argmax 得到类别图，再按色卡上色；\n2. Mask R-CNN 实例分割的 forward 输出 boxes 与 masks，逐框取该类别的掩模，缩放到框的大小再贴回；\n3. 语义分割给每个像素类别标签，实例分割还要区分同一类别中的不同个体；\n4. 两者的后处理不同：分割看逐像素类别图，实例分割要按框裁剪掩模，避免把相邻同类目标糊成一片。" },
    { "question": "请比较 SIFT 与 ORB 局部特征的差异", "difficulty": "难", "answer": "【SIFT 与 ORB 比较】\n1. SIFT：识别对尺度和旋转不变的关键点，并根据梯度方向和幅度计算浮点描述子；\n2. ORB：把 FAST 角点检测和 BRIEF 描述子结合，并加入方向信息，描述子为二进制串；\n3. 匹配距离：SIFT 常用欧氏距离或 FLANN，ORB 常用汉明距离或 BFMatcher；\n4. 特性权衡：SIFT 鲁棒性更强但计算更重，ORB 速度快、适合实时和资源受限场景；\n5. 两者都同时具备关键点检测与描述子构造能力。" },
    { "question": "请比较 Harris、Shi-Tomasi、FAST 与 Blob 四类角点或兴趣点检测方法的特点", "difficulty": "难", "answer": "【角点与兴趣点检测方法】\n1. Harris：利用图像强度二阶导数计算角点响应并阈值化，经典直观，但不提供描述子，也不具备尺度不变性；\n2. Shi-Tomasi：对 Harris 的改进，用 2×2 梯度矩阵的最小特征值选点，对噪声更稳健，适合跟踪；\n3. FAST：测试像素周围圆形区域判断角点，速度快，适合实时视觉、移动端和 SLAM，但不负责描述子构造；\n4. Blob：用高斯拉普拉斯滤波器检测亮/暗斑块区域，更关注局部显著区域而不只是尖锐角点。" },
    { "question": "请简述评价目标检测模型时除 mAP 外还应关注哪些方面", "difficulty": "难", "answer": "【目标检测的综合评价】\n1. 速度：能否实时，一阶段方法一次前向通常比二阶段快；\n2. 模型规模：参数量与存储大小，影响部署成本；\n3. 不同 IoU 阈值下的表现：高阈值更能反映定位精度；\n4. 分场景指标：小目标、遮挡目标、稀有类别，避免总体指标掩盖短板；\n5. 误检与漏检的权衡：依据 Precision-Recall 曲线或业务对漏检、误检的容忍度选择工作点。" },
    { "question": "请简述均值滤波与高斯滤波的区别", "difficulty": "中", "answer": "【均值滤波与高斯滤波】\n1. 均值滤波对邻域内所有像素等权平均，实现简单；\n2. 高斯滤波按高斯函数加权，离中心越近权重越大，更能强调中心像素；\n3. 两者都能抑制噪声，但都会不同程度模糊边缘；\n4. 高斯滤波平滑自然，常用于预处理；选择时看噪声类型和后续任务。" },
    { "question": "请简述图像金字塔及其在多尺度视觉任务中的作用", "difficulty": "中", "answer": "【图像金字塔】\n1. 图像金字塔是同一图像不同分辨率的子图集合，最大图像在底部、最小在顶部；\n2. Gaussian 金字塔反复用 Gaussian 滤波平滑后降采样，每层是上一层的二分之一大小，可用 pyrDown 构建；\n3. Laplacian 金字塔由每层 Gaussian 金字塔与下一层上采样并平滑后的版本之差形成，代表降采样时损失的信息；\n4. 作用是让同一目标在不同尺度下都能被观察和处理：高分辨率层保留细节，低分辨率层关注整体结构，常用于图像融合、目标检测和特征匹配。" },
    { "question": "请简述卷积操作中 padding 与 stride 的作用", "difficulty": "中", "answer": "【padding 与 stride】\n1. padding 在输入边界补零，可保持输出尺寸、避免边缘信息在逐层卷积中过快丢失；\n2. stride 控制卷积核滑动步长，步幅越大输出尺寸越小、计算量越低；\n3. 输出尺寸由输入尺寸、核大小、padding 与 stride 共同决定；\n4. 实际设计中常用 padding 保持尺寸、用 stride 或池化做下采样，兼顾空间分辨率与计算成本。" },
    { "question": "请简述 OpenCV DNN 模块做一次推理的完整流程，以及分类、检测、分割三类任务在输出解析上的差别", "difficulty": "中", "answer": "【DNN 推理流程】\n1. readNet 加载 ONNX 或 TensorFlow 等预训练模型；\n2. blobFromImage 预处理：缩放、设置输入尺寸、均值减除、swapRB 交换通道、可选裁剪，得到 NCHW 的 blob；\n3. setInput 送入网络，forward 前向计算得到输出张量；\n4. 打印 out.shape，按任务解析：分类输出类别分数，用 argsort 取 top-k；检测输出框与类别分数，做阈值过滤、NMS，再还原坐标；分割输出逐像素类别分数，argmax 得到类别图并按色卡上色；\n5. 按任务绘制边界框、标签或叠加分割色图。" },
    { "question": "请简述非极大值抑制（NMS）在目标检测中的作用", "difficulty": "中", "answer": "【非极大值抑制的作用】\n1. 检测器常对同一目标产生多个高度重叠的候选框，NMS 用于去除冗余框；\n2. 基本流程是按置信度排序，保留得分最高的框，并删除与其 IoU 超过阈值的其他框，重复至无剩余框；\n3. IoU 阈值过小会误删相邻目标的框，过大则会留下重复框；\n4. NMS 通常作为检测后处理步骤，直接影响最终输出的精度与速度。" },
    { "question": "请简述分水岭分割的基本思想、过度分割的原因以及基于标记的分割流程", "difficulty": "难", "answer": "【分水岭分割】\n1. 基本思想：把灰度图看作地形图，像素强度代表海拔，局部最小值是盆地底部；从盆地底部注水，不同盆地水面相遇处筑坝，形成分水岭线；\n2. 过度分割：噪声或干扰产生大量细小局部极值，导致图像被切成过多小区域；\n3. 基于标记的流程：先确定前景（如 Otsu + 开运算 + 距离变换取核心区域）、确定背景，二者之外的区域为未知区域；\n4. 用 connectedComponents 给确定前景打上不同标记，背景标记为 0；\n5. 对标记图像调用 watershed，让分水岭从标记出发扩张，在不同标记相遇处画出边界。" },
    { "question": "请简述 findContours 的常用检索模式，以及凸包与凸缺陷在形状分析中的用途", "difficulty": "中", "answer": "【轮廓检索与凸包】\n1. 输入通常是二值图，前景为白色；\n2. 检索模式：RETR_EXTERNAL 只保留最外层轮廓；RETR_LIST 返回所有轮廓但不建父子关系；RETR_CCOMP 组织为两层（外轮廓与内孔洞）；RETR_TREE 保留完整层级树；\n3. CHAIN_APPROX_SIMPLE 会压缩轮廓，只保留关键点；\n4. 凸包 convexHull 是最逼近轮廓的凸多边形，可用来分析整体外形；\n5. 凸包与轮廓之间的凹陷即凸缺陷，convexityDefects 可给出缺陷位置与深度，常用于手势指缝检测、缺陷定位；\n6. 面积比 contourArea(cnt)/contourArea(hull) 可用于判断握拳或伸指。" },
    { "question": "请简述 K-means 聚类的算法流程、主要局限以及选择簇数 K 的常用方法", "difficulty": "中", "answer": "【K-means 聚类】\n1. 流程：随机选 K 个初始质心 → 把每个样本分配给最近的质心 → 把质心更新为簇内样本均值 → 重复直到质心不再变化；\n2. 目标是最小化畸变函数（每个样本到所属质心的距离平方和）；\n3. 局限：需预先指定 K，对初始化敏感、可能陷入局部最优，簇形状与大小差异大时效果差；\n4. 簇数选择：惯性- K 曲线的肘部法则；轮廓系数（越接近 +1 越好）；多次随机初始化取最低惯性；\n5. 轮廓系数 s = (b - a) / max(a, b)，a 为簇内平均距离，b 为最近其他簇的平均距离。" },
    { "question": "请简述 SVM 的最大间隔思想、核技巧的作用以及软间隔与惩罚系数 C 的含义", "difficulty": "难", "answer": "【SVM】\n1. 最大间隔：寻找把两类分开且间隔最大的超平面，间隔为 2/||w||，最大化间隔等价于最小化 ||w||²/2；\n2. 支持向量：位于类别边缘、决定间隔和决策面的关键样本，对偶解中只有 α_i > 0 的样本是支持向量；\n3. 核技巧：把样本隐式映射到高维空间，核函数直接给出高维内积 κ(xi, xj)，避免显式计算 φ(x)；常用线性核、多项式核、高斯核、拉普拉斯核、Sigmoid 核；\n4. 软间隔：允许部分样本违反间隔约束，引入松弛变量 ξ_i 和铰链损失，在间隔与误分类之间折中；\n5. 惩罚系数 C 越大越不能容忍训练错误，间隔越窄、易过拟合；C 越小越宽容、间隔越宽、易欠拟合；调参前通常先标准化特征。" },
    { "question": "请简述 PCA 的算法流程，以及中心化与标准化的选择依据", "difficulty": "中", "answer": "【PCA】\n1. 流程：对特征做均值归一化（减均值）→ 计算协方差矩阵 → 对协方差矩阵做特征值分解，或对中心化数据做 SVD → 特征值从大到小排序 → 取前 k 个特征向量组成投影矩阵 → 把数据投影到 k 维空间；\n2. 主成分是原始特征的线性组合，彼此正交，方差依次递减；\n3. 中心化（只减均值）适用于特征同量纲，如像素、HOG；标准化（再除以标准差）适用于特征量纲不同，如颜色直方图、纹理、形状混合；\n4. 不标准化时方差大的特征会独占第一主成分；\n5. 主成分数可由累积方差解释率（如 90%~95%）、碎石图或 Kaiser 准则确定。" },
    { "question": "请简述卡尔曼滤波的预测—更新循环，以及卡尔曼增益的含义", "difficulty": "中", "answer": "【卡尔曼滤波】\n1. 预测：用运动模型外推状态，如匀速模型下 x̂_{k|k-1} = x̂_{k-1} + Δt·v̂_{k-1}，同时外推协方差 p_{k|k-1} = p_{k-1} + Δt²·p^v_{k-1}；\n2. 更新：计算卡尔曼增益 K_k = p_{k|k-1} / (p_{k|k-1} + r_k)，再融合量测：x̂_k = x̂_{k|k-1} + K_k(z_k - x̂_{k|k-1})；\n3. 协方差更新：p_k = (1 - K_k)p_{k|k-1}；\n4. 增益含义：K_k 是量测权重，预测不确定性高或量测不确定性低时 K_k 趋近 1，更相信量测；反之趋近 0，更相信预测；\n5. 每步只依赖上一步结果，适合实时跟踪；平稳高斯条件下增益收敛为常数，退化为 α-β 滤波。" },
    { "question": "请比较 ID3、C4.5、CART 的划分准则差异，以及随机森林与 Boosting 的主要区别", "difficulty": "难", "answer": "【决策树与集成学习】\n1. ID3 使用信息增益，偏向取值较多的特征；C4.5 使用信息增益比，并支持连续特征、缺失值与剪枝；CART 使用基尼指数（分类）或均方误差（回归），总是生成二叉树；\n2. 剪枝分预剪枝（生长中提前停止）与后剪枝（先生成完整树再回剪）；\n3. 随机森林是 Bagging 的扩展，双重随机：样本自助采样 + 节点分裂时随机选特征子集，树并行训练，主要降低方差；\n4. AdaBoost 串行训练，后一轮更关注前一轮分错的样本，按错误率给学习器加权，主要降低偏差；\n5. GBDT 串行训练，每轮用回归树拟合当前损失函数的负梯度，再乘学习率累加；\n6. Stacking 用元学习器学习基模型的组合方式，元特征需用 out-of-fold 预测构造。" }
  ]
};
