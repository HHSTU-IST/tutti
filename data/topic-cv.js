// 图像处理课程（纯数据题库）。
// 下面 `module.exports =` 之后必须是一段能被严格 JSON.parse 解析的 JSON 文本：
// 不要加注释、尾逗号、单引号字符串或 TypeScript 语法——scripts/topic-bank.test.cjs 会逐题校验，
// 网页端、组卷脚本与小程序读的都是这个文件。
module.exports = {
    "_config": {
        "title": "图像处理课程",
        "topicOrder": [
            "base",
            "image",
            "color",
            "filter",
            "edge",
            "feature",
            "geometry",
            "deep",
            "eval"
        ],
        "topicNameMap": {
            "base": "基础概念",
            "image": "图像表示",
            "color": "颜色空间",
            "filter": "滤波卷积",
            "edge": "边缘与形态学",
            "feature": "特征与匹配",
            "geometry": "几何变换",
            "deep": "深度视觉",
            "eval": "评价指标",
            "combined": "综合题"
        }
    },
    "base": {
        "single": [
            {
                "question": "计算机视觉的核心目标是什么？",
                "difficulty": "易",
                "options": [
                    "让计算机理解图像和视频",
                    "只压缩文件大小",
                    "只生成随机图案",
                    "只提高网络速度"
                ],
                "answer": 0,
                "explain": "计算机视觉关注从视觉数据中获取和理解信息。"
            },
            {
                "question": "下列哪一项是计算机视觉的典型任务？",
                "difficulty": "易",
                "options": [
                    "目标检测",
                    "数据库索引",
                    "操作系统调度",
                    "编译优化"
                ],
                "answer": 0,
                "explain": "目标检测是视觉中的经典任务。"
            },
            {
                "question": "图像分类任务通常输出什么？",
                "difficulty": "易",
                "options": [
                    "整张图像的类别",
                    "每个像素的坐标",
                    "相机焦距",
                    "网络带宽"
                ],
                "answer": 0,
                "explain": "分类判断整张图像属于哪一类。"
            },
            {
                "question": "目标检测相比图像分类多了哪类输出？",
                "difficulty": "易",
                "options": [
                    "目标位置",
                    "文件路径",
                    "音频波形",
                    "程序变量名"
                ],
                "answer": 0,
                "explain": "检测需要输出类别和位置框。"
            },
            {
                "question": "图像分割任务更关注什么？",
                "difficulty": "易",
                "options": [
                    "像素级或区域级类别",
                    "CPU 主频",
                    "键盘输入速度",
                    "文件扩展名"
                ],
                "answer": 0,
                "explain": "分割通常给像素或区域分配标签。"
            },
            {
                "question": "传统计算机视觉方法通常更依赖什么？",
                "difficulty": "中",
                "options": [
                    "人工设计特征",
                    "随机删除图像",
                    "只用文本规则",
                    "不需要任何数据"
                ],
                "answer": 0,
                "explain": "传统方法常依赖边缘、角点、纹理等手工特征。"
            },
            {
                "question": "深度学习视觉方法相比传统方法的主要优势之一是？",
                "difficulty": "中",
                "options": [
                    "能自动学习多层特征",
                    "完全不需要训练数据",
                    "只能处理黑白图",
                    "不需要计算资源"
                ],
                "answer": 0,
                "explain": "CNN 等模型可从数据中学习层级特征。"
            },
            {
                "question": "下列哪项不是常见视觉数据？",
                "difficulty": "易",
                "options": [
                    "图像",
                    "视频",
                    "深度图",
                    "源代码语法树"
                ],
                "answer": 3,
                "explain": "源代码语法树不是典型视觉数据。"
            }
        ],
        "judge": [
            {
                "question": "计算机视觉只研究灰度图，不研究彩色图。",
                "difficulty": "易",
                "answer": false,
                "explain": "视觉研究灰度图、彩色图、视频、深度图等多种数据。"
            },
            {
                "question": "目标检测需要判断图像中目标的位置。",
                "difficulty": "易",
                "answer": true,
                "explain": "检测输出类别和边界框。"
            },
            {
                "question": "图像分类通常不需要输出目标框。",
                "difficulty": "易",
                "answer": true,
                "explain": "分类只输出整体类别。"
            },
            {
                "question": "图像分割可以得到更细粒度的空间结果。",
                "difficulty": "中",
                "answer": true,
                "explain": "分割通常达到像素级或区域级。"
            },
            {
                "question": "计算机视觉应用包括人脸识别、自动驾驶感知和医学影像分析。",
                "difficulty": "易",
                "answer": true,
                "explain": "这些都是典型视觉应用。"
            },
            {
                "question": "深度学习出现后，所有传统视觉方法都完全没有价值。",
                "difficulty": "中",
                "answer": false,
                "explain": "传统方法仍常用于预处理、几何估计和可解释场景。"
            }
        ],
        "fill": [
            {
                "question": "计算机视觉的输入通常是图像或______。",
                "difficulty": "易",
                "answer": "视频",
                "explain": "视频是连续图像序列。"
            },
            {
                "question": "目标检测通常输出目标类别和______。",
                "difficulty": "易",
                "answer": "位置",
                "explain": "位置常用边界框表示。"
            },
            {
                "question": "图像分割常把类别标签分配到像素或______。",
                "difficulty": "中",
                "answer": "区域",
                "explain": "语义分割和实例分割都关注空间区域。"
            }
        ]
    },
    "image": {
        "single": [
            {
                "question": "数字图像最基本的组成单元是什么？",
                "difficulty": "易",
                "options": [
                    "像素",
                    "句子",
                    "函数",
                    "数据库表"
                ],
                "answer": 0,
                "explain": "像素是数字图像的最小采样单元。"
            },
            {
                "question": "一幅 640×480 图像共有多少个像素？",
                "difficulty": "易",
                "options": [
                    "307200",
                    "1120",
                    "160000",
                    "480"
                ],
                "answer": 0,
                "explain": "像素数为 640×480=307200。"
            },
            {
                "question": "8 位灰度图中单个像素通常有多少种取值？",
                "difficulty": "易",
                "options": [
                    "2",
                    "16",
                    "256",
                    "1024"
                ],
                "answer": 2,
                "explain": "8 位可表示 2^8=256 个灰度级。"
            },
            {
                "question": "图像直方图主要描述什么？",
                "difficulty": "易",
                "options": [
                    "灰度或颜色值分布",
                    "相机品牌",
                    "文件创建时间",
                    "网络延迟"
                ],
                "answer": 0,
                "explain": "直方图统计像素值出现频数。"
            },
            {
                "question": "采样过程主要对应图像的哪种离散化？",
                "difficulty": "中",
                "options": [
                    "空间坐标离散化",
                    "类别标签随机化",
                    "程序语句压缩",
                    "模型参数冻结"
                ],
                "answer": 0,
                "explain": "采样把连续空间变成像素网格。"
            },
            {
                "question": "量化过程主要对应图像的哪种离散化？",
                "difficulty": "中",
                "options": [
                    "亮度或颜色值离散化",
                    "相机位置离散化",
                    "文件名排序",
                    "样本数量扩充"
                ],
                "answer": 0,
                "explain": "量化把连续强度映射到有限级。"
            },
            {
                "question": "图像坐标系中常见的原点位置是？",
                "difficulty": "中",
                "options": [
                    "左上角",
                    "左下角",
                    "图像中心",
                    "随机位置"
                ],
                "answer": 0,
                "explain": "多数图像库使用左上角作为原点。"
            },
            {
                "question": "图像归一化常见目的是什么？",
                "difficulty": "中",
                "options": [
                    "让数值范围更适合模型处理",
                    "删除所有颜色",
                    "改变图像语义类别",
                    "保证图像不含噪声"
                ],
                "answer": 0,
                "explain": "归一化可改善数值尺度和训练稳定性。"
            }
        ],
        "judge": [
            {
                "question": "分辨率越高，图像一定包含越多语义信息。",
                "difficulty": "中",
                "answer": false,
                "explain": "高分辨率像素更多，但语义信息还受内容、噪声和成像质量影响。"
            },
            {
                "question": "8 位灰度图的像素值通常在 0 到 255 之间。",
                "difficulty": "易",
                "answer": true,
                "explain": "8 位灰度有 256 个等级。"
            },
            {
                "question": "直方图能直接表示像素的空间位置关系。",
                "difficulty": "中",
                "answer": false,
                "explain": "普通直方图统计频数，丢失空间布局。"
            },
            {
                "question": "图像噪声可能影响边缘检测和识别效果。",
                "difficulty": "易",
                "answer": true,
                "explain": "噪声会干扰局部灰度变化和特征提取。"
            },
            {
                "question": "灰度图每个像素通常只保存一个亮度值。",
                "difficulty": "易",
                "answer": true,
                "explain": "灰度图没有独立的 RGB 三通道。"
            },
            {
                "question": "量化位数越低，越容易出现灰度层次损失。",
                "difficulty": "中",
                "answer": true,
                "explain": "量化级数少会造成细节损失。"
            }
        ],
        "fill": [
            {
                "question": "8 位灰度图通常有______个灰度级。",
                "difficulty": "易",
                "answer": "256",
                "explain": "2 的 8 次方等于 256。"
            },
            {
                "question": "图像宽为 100、高为 50，则总像素数为______。",
                "difficulty": "易",
                "answer": "5000",
                "explain": "总像素数为宽乘高。"
            },
            {
                "question": "普通图像直方图统计的是像素值出现的______。",
                "difficulty": "易",
                "answer": "频数",
                "explain": "也可归一化为概率分布。"
            }
        ]
    },
    "color": {
        "single": [
            {
                "question": "RGB 图像通常包含哪三个通道？",
                "difficulty": "易",
                "options": [
                    "红绿蓝",
                    "黑白灰",
                    "高宽深",
                    "明暗边"
                ],
                "answer": 0,
                "explain": "RGB 分别表示 Red、Green、Blue。"
            },
            {
                "question": "HSV 中 H 表示什么？",
                "difficulty": "易",
                "options": [
                    "色调",
                    "高度",
                    "热度",
                    "直方图"
                ],
                "answer": 0,
                "explain": "H 是 Hue，表示色调。"
            },
            {
                "question": "HSV 中 S 表示什么？",
                "difficulty": "易",
                "options": [
                    "饱和度",
                    "尺度",
                    "速度",
                    "采样率"
                ],
                "answer": 0,
                "explain": "S 是 Saturation，表示饱和度。"
            },
            {
                "question": "HSV 中 V 表示什么？",
                "difficulty": "易",
                "options": [
                    "明度",
                    "体积",
                    "向量",
                    "方差"
                ],
                "answer": 0,
                "explain": "V 是 Value，表示明度。"
            },
            {
                "question": "在颜色分割中，HSV 相比 RGB 的常见优势是？",
                "difficulty": "中",
                "options": [
                    "颜色属性更接近人类直观感受",
                    "完全不受光照影响",
                    "只能表示灰度",
                    "不需要阈值"
                ],
                "answer": 0,
                "explain": "HSV 把色调、饱和度和明度分开，便于按颜色阈值处理。"
            },
            {
                "question": "把彩色图转换成灰度图通常会损失什么信息？",
                "difficulty": "易",
                "options": [
                    "颜色信息",
                    "图像宽度",
                    "像素数量",
                    "文件路径"
                ],
                "answer": 0,
                "explain": "灰度图保留亮度，丢失独立颜色通道。"
            },
            {
                "question": "YCbCr 中 Y 通道通常表示什么？",
                "difficulty": "中",
                "options": [
                    "亮度",
                    "蓝色坐标",
                    "红色坐标",
                    "边缘强度"
                ],
                "answer": 0,
                "explain": "Y 通道表示亮度，Cb/Cr 表示色度。"
            },
            {
                "question": "白平衡主要用于校正什么问题？",
                "difficulty": "中",
                "options": [
                    "不同光源导致的颜色偏差",
                    "图像尺寸过大",
                    "目标框过小",
                    "网络训练轮数不足"
                ],
                "answer": 0,
                "explain": "白平衡让白色物体在不同光照下尽量保持白色。"
            }
        ],
        "judge": [
            {
                "question": "RGB 的三个通道分别是红、绿、蓝。",
                "difficulty": "易",
                "answer": true,
                "explain": "RGB 是最常见颜色空间之一。"
            },
            {
                "question": "HSV 的 H 通道表示图像高度。",
                "difficulty": "易",
                "answer": false,
                "explain": "H 表示 Hue，即色调。"
            },
            {
                "question": "灰度图不能保留完整颜色信息。",
                "difficulty": "易",
                "answer": true,
                "explain": "灰度图通常只保留亮度。"
            },
            {
                "question": "不同颜色空间适合不同视觉任务。",
                "difficulty": "中",
                "answer": true,
                "explain": "例如 HSV 适合颜色阈值分割，YCbCr 常用于视频编码。"
            },
            {
                "question": "颜色直方图完全不受光照变化影响。",
                "difficulty": "中",
                "answer": false,
                "explain": "光照变化会影响颜色分布。"
            },
            {
                "question": "白平衡可以缓解图像整体偏色。",
                "difficulty": "易",
                "answer": true,
                "explain": "白平衡常用于颜色校正。"
            }
        ],
        "fill": [
            {
                "question": "RGB 中 B 表示______。",
                "difficulty": "易",
                "answer": "蓝色",
                "explain": "B 是 Blue。"
            },
            {
                "question": "HSV 中用于表示色调的是______通道。",
                "difficulty": "易",
                "answer": "H",
                "explain": "H 是 Hue。"
            },
            {
                "question": "把 RGB 转成灰度通常会丢失______信息。",
                "difficulty": "易",
                "answer": "颜色",
                "explain": "灰度图只保留亮度或强度。"
            }
        ]
    },
    "filter": {
        "single": [
            {
                "question": "图像卷积操作的核心是什么？",
                "difficulty": "易",
                "options": [
                    "卷积核滑动加权求和",
                    "随机改变文件名",
                    "删除所有像素",
                    "只统计图像大小"
                ],
                "answer": 0,
                "explain": "卷积用局部窗口和卷积核计算新像素值。"
            },
            {
                "question": "均值滤波的主要作用是什么？",
                "difficulty": "易",
                "options": [
                    "平滑图像",
                    "增强所有边缘",
                    "估计相机位姿",
                    "输出目标类别"
                ],
                "answer": 0,
                "explain": "均值滤波用邻域平均降低噪声。"
            },
            {
                "question": "中值滤波特别适合处理哪类噪声？",
                "difficulty": "中",
                "options": [
                    "椒盐噪声",
                    "语义噪声",
                    "类别不平衡",
                    "网络丢包"
                ],
                "answer": 0,
                "explain": "中值滤波能有效抑制孤立亮暗点。"
            },
            {
                "question": "高斯滤波中的权重分布通常由什么决定？",
                "difficulty": "中",
                "options": [
                    "高斯函数",
                    "随机函数",
                    "字符串长度",
                    "文件格式"
                ],
                "answer": 0,
                "explain": "离中心越近权重通常越大。"
            },
            {
                "question": "卷积核尺寸变大通常会带来什么影响？",
                "difficulty": "中",
                "options": [
                    "感受野增大，计算量增加",
                    "像素数量必定减少为 0",
                    "颜色通道自动消失",
                    "模型不再需要训练"
                ],
                "answer": 0,
                "explain": "大核覆盖更大邻域，也需要更多计算。"
            },
            {
                "question": "图像锐化滤波通常强调什么？",
                "difficulty": "中",
                "options": [
                    "局部灰度变化",
                    "文件压缩率",
                    "相机品牌",
                    "键盘输入"
                ],
                "answer": 0,
                "explain": "锐化增强边缘和细节。"
            },
            {
                "question": "卷积中的 padding 主要影响什么？",
                "difficulty": "中",
                "options": [
                    "输出特征图尺寸",
                    "样本标签名称",
                    "显示器亮度",
                    "训练集类别数"
                ],
                "answer": 0,
                "explain": "填充会影响边界处计算和输出大小。"
            },
            {
                "question": "低通滤波通常保留图像中的什么成分？",
                "difficulty": "中",
                "options": [
                    "低频平滑成分",
                    "全部高频噪声",
                    "目标类别编号",
                    "图像文件名"
                ],
                "answer": 0,
                "explain": "低通滤波抑制高频，保留平滑变化。"
            }
        ],
        "judge": [
            {
                "question": "均值滤波可能导致图像边缘变模糊。",
                "difficulty": "易",
                "answer": true,
                "explain": "平滑会削弱边缘细节。"
            },
            {
                "question": "中值滤波对椒盐噪声通常比较有效。",
                "difficulty": "易",
                "answer": true,
                "explain": "中位数能去除孤立极端值。"
            },
            {
                "question": "卷积核只能是 1×1 大小。",
                "difficulty": "易",
                "answer": false,
                "explain": "常见卷积核包括 3×3、5×5 等。"
            },
            {
                "question": "高斯滤波是一种常见平滑滤波。",
                "difficulty": "易",
                "answer": true,
                "explain": "常用于去噪和预处理。"
            },
            {
                "question": "卷积操作完全不使用邻域信息。",
                "difficulty": "易",
                "answer": false,
                "explain": "卷积正是利用局部邻域。"
            },
            {
                "question": "锐化会增强图像局部变化，但也可能放大噪声。",
                "difficulty": "中",
                "answer": true,
                "explain": "噪声也属于高频变化，可能被增强。"
            }
        ],
        "fill": [
            {
                "question": "卷积操作用小矩阵在图像上滑动，这个小矩阵称为______。",
                "difficulty": "易",
                "answer": "卷积核",
                "explain": "也可称滤波器或 kernel。"
            },
            {
                "question": "中值滤波常用于去除______噪声。",
                "difficulty": "易",
                "answer": "椒盐",
                "explain": "椒盐噪声表现为孤立黑白点。"
            },
            {
                "question": "低通滤波通常会使图像更______。",
                "difficulty": "易",
                "answer": "平滑",
                "explain": "低通抑制高频细节和噪声。"
            }
        ]
    },
    "edge": {
        "single": [
            {
                "question": "边缘通常对应图像中什么发生明显变化的位置？",
                "difficulty": "易",
                "options": [
                    "灰度或颜色",
                    "文件名称",
                    "存储路径",
                    "相机序列号"
                ],
                "answer": 0,
                "explain": "边缘是局部强度突变区域。"
            },
            {
                "question": "Sobel 算子主要用于估计什么？",
                "difficulty": "易",
                "options": [
                    "图像梯度",
                    "相机内参",
                    "网络协议",
                    "文件权限"
                ],
                "answer": 0,
                "explain": "Sobel 用差分近似梯度。"
            },
            {
                "question": "Canny 边缘检测第一步通常是什么？",
                "difficulty": "中",
                "options": [
                    "高斯平滑去噪",
                    "随机打乱像素",
                    "直接输出类别",
                    "删除图像边界"
                ],
                "answer": 0,
                "explain": "Canny 先平滑，降低噪声干扰。"
            },
            {
                "question": "非极大值抑制在 Canny 中的作用是？",
                "difficulty": "中",
                "options": [
                    "细化边缘",
                    "增加图像亮度",
                    "生成颜色直方图",
                    "计算训练损失"
                ],
                "answer": 0,
                "explain": "它保留梯度方向上的局部极大响应。"
            },
            {
                "question": "二值形态学中的腐蚀操作通常会使前景区域怎样变化？",
                "difficulty": "易",
                "options": [
                    "收缩",
                    "扩张",
                    "旋转",
                    "变成彩色"
                ],
                "answer": 0,
                "explain": "腐蚀会缩小前景。"
            },
            {
                "question": "二值形态学中的膨胀操作通常会使前景区域怎样变化？",
                "difficulty": "易",
                "options": [
                    "扩张",
                    "收缩",
                    "随机消失",
                    "变为灰度"
                ],
                "answer": 0,
                "explain": "膨胀会扩大前景。"
            },
            {
                "question": "开运算的操作顺序是什么？",
                "difficulty": "中",
                "options": [
                    "先腐蚀后膨胀",
                    "先膨胀后腐蚀",
                    "先旋转后缩放",
                    "先分类后检测"
                ],
                "answer": 0,
                "explain": "开运算常用于去除小前景噪声。"
            },
            {
                "question": "闭运算的操作顺序是什么？",
                "difficulty": "中",
                "options": [
                    "先膨胀后腐蚀",
                    "先腐蚀后膨胀",
                    "先二值化后彩色化",
                    "先检测后训练"
                ],
                "answer": 0,
                "explain": "闭运算常用于填补小空洞。"
            }
        ],
        "judge": [
            {
                "question": "边缘检测对噪声完全不敏感。",
                "difficulty": "中",
                "answer": false,
                "explain": "噪声也会造成局部突变，干扰边缘。"
            },
            {
                "question": "Sobel 算子可以用于计算图像梯度近似。",
                "difficulty": "易",
                "answer": true,
                "explain": "Sobel 是常见一阶梯度算子。"
            },
            {
                "question": "Canny 边缘检测通常包含双阈值连接。",
                "difficulty": "中",
                "answer": true,
                "explain": "双阈值用于连接强弱边缘。"
            },
            {
                "question": "腐蚀操作会扩张二值图像前景。",
                "difficulty": "易",
                "answer": false,
                "explain": "腐蚀会收缩前景。"
            },
            {
                "question": "膨胀操作可以填补一些小空洞或连接断裂区域。",
                "difficulty": "中",
                "answer": true,
                "explain": "膨胀会扩大前景区域。"
            },
            {
                "question": "开运算等于先膨胀后腐蚀。",
                "difficulty": "中",
                "answer": false,
                "explain": "开运算是先腐蚀后膨胀。"
            }
        ],
        "fill": [
            {
                "question": "Sobel 算子常用于估计图像______。",
                "difficulty": "易",
                "answer": "梯度",
                "explain": "梯度反映局部变化方向和强度。"
            },
            {
                "question": "形态学开运算是先腐蚀后______。",
                "difficulty": "易",
                "answer": "膨胀",
                "explain": "开运算常去除小前景噪声。"
            },
            {
                "question": "形态学闭运算是先膨胀后______。",
                "difficulty": "易",
                "answer": "腐蚀",
                "explain": "闭运算常填补小孔洞。"
            }
        ]
    },
    "feature": {
        "single": [
            {
                "question": "角点的典型特点是什么？",
                "difficulty": "中",
                "options": [
                    "局部两个方向灰度变化都明显",
                    "整幅图完全均匀",
                    "只存在单一颜色",
                    "没有任何纹理"
                ],
                "answer": 0,
                "explain": "角点在多个方向上都有明显变化，便于定位。"
            },
            {
                "question": "局部特征描述子的主要作用是什么？",
                "difficulty": "中",
                "options": [
                    "描述关键点附近的局部模式",
                    "改变图像文件扩展名",
                    "生成随机标签",
                    "删除所有背景"
                ],
                "answer": 0,
                "explain": "描述子用于比较和匹配局部区域。"
            },
            {
                "question": "SIFT 特征的优势通常包括什么？",
                "difficulty": "中",
                "options": [
                    "尺度和旋转鲁棒性较强",
                    "只能处理纯黑图",
                    "不需要提取关键点",
                    "完全不受遮挡影响"
                ],
                "answer": 0,
                "explain": "SIFT 设计上考虑尺度和方向。"
            },
            {
                "question": "ORB 特征常见优势是什么？",
                "difficulty": "中",
                "options": [
                    "速度快，适合实时应用",
                    "只能用于医学图像",
                    "必须使用 GPU",
                    "不能做匹配"
                ],
                "answer": 0,
                "explain": "ORB 是快速二进制特征。"
            },
            {
                "question": "特征匹配中常用描述子之间的什么来判断相似？",
                "difficulty": "易",
                "options": [
                    "距离",
                    "文件大小",
                    "创建时间",
                    "图像标题"
                ],
                "answer": 0,
                "explain": "常用欧氏距离或汉明距离。"
            },
            {
                "question": "RANSAC 在特征匹配后常用于什么？",
                "difficulty": "难",
                "options": [
                    "剔除外点并估计模型",
                    "提高显示器亮度",
                    "生成更多颜色通道",
                    "压缩源代码"
                ],
                "answer": 0,
                "explain": "RANSAC 可在含错误匹配时鲁棒估计几何模型。"
            },
            {
                "question": "二进制描述子常用哪种距离进行匹配？",
                "difficulty": "中",
                "options": [
                    "汉明距离",
                    "曼哈顿城区面积",
                    "文件路径距离",
                    "训练轮数差"
                ],
                "answer": 0,
                "explain": "ORB 等二进制描述子常用汉明距离。"
            },
            {
                "question": "纹理特征主要描述图像中的什么？",
                "difficulty": "中",
                "options": [
                    "局部重复模式和粗细变化",
                    "相机电池容量",
                    "网页结构",
                    "数据库主键"
                ],
                "answer": 0,
                "explain": "纹理反映局部灰度或颜色排列规律。"
            }
        ],
        "judge": [
            {
                "question": "角点通常比大面积平坦区域更适合做特征匹配。",
                "difficulty": "中",
                "answer": true,
                "explain": "角点更容易被稳定定位和区分。"
            },
            {
                "question": "描述子越相似，两个关键点越可能对应同一物理点。",
                "difficulty": "中",
                "answer": true,
                "explain": "匹配通常基于描述子相似度。"
            },
            {
                "question": "SIFT 完全不受尺度变化影响。",
                "difficulty": "中",
                "answer": false,
                "explain": "SIFT 较鲁棒，但不是绝对不受影响。"
            },
            {
                "question": "ORB 是一种常见快速局部特征。",
                "difficulty": "易",
                "answer": true,
                "explain": "ORB 适合实时或资源受限场景。"
            },
            {
                "question": "RANSAC 可以帮助减少错误匹配对几何估计的影响。",
                "difficulty": "难",
                "answer": true,
                "explain": "RANSAC 通过随机采样寻找内点一致模型。"
            },
            {
                "question": "所有局部特征都只能用于分类，不能用于拼接。",
                "difficulty": "中",
                "answer": false,
                "explain": "局部特征常用于图像拼接、定位和三维重建。"
            }
        ],
        "fill": [
            {
                "question": "ORB 等二进制描述子常用______距离进行匹配。",
                "difficulty": "中",
                "answer": "汉明",
                "explain": "汉明距离统计二进制位不同的数量。"
            },
            {
                "question": "RANSAC 常用于剔除错误匹配中的______。",
                "difficulty": "难",
                "answer": "外点",
                "explain": "外点不符合主要几何模型。"
            },
            {
                "question": "SIFT 的中文常译为尺度不变______变换。",
                "difficulty": "中",
                "answer": "特征",
                "explain": "SIFT 是 Scale-Invariant Feature Transform。"
            }
        ]
    },
    "geometry": {
        "single": [
            {
                "question": "平移变换主要改变图像中物体的什么？",
                "difficulty": "易",
                "options": [
                    "位置",
                    "类别",
                    "颜色空间定义",
                    "文件权限"
                ],
                "answer": 0,
                "explain": "平移会改变坐标位置。"
            },
            {
                "question": "仿射变换可以保持什么性质？",
                "difficulty": "中",
                "options": [
                    "平行线仍平行",
                    "所有角度完全不变",
                    "所有长度完全不变",
                    "像素值不可能变化"
                ],
                "answer": 0,
                "explain": "仿射变换保持直线和平行性。"
            },
            {
                "question": "透视变换相比仿射变换更能描述什么现象？",
                "difficulty": "中",
                "options": [
                    "近大远小",
                    "文件重命名",
                    "亮度归一化",
                    "通道交换"
                ],
                "answer": 0,
                "explain": "透视投影会产生近大远小。"
            },
            {
                "question": "单应矩阵常用于描述什么关系？",
                "difficulty": "难",
                "options": [
                    "同一平面在两幅图像之间的投影关系",
                    "音频和文本之间的关系",
                    "数据库表之间的关系",
                    "CPU 和内存之间的关系"
                ],
                "answer": 0,
                "explain": "平面场景或纯旋转相机常可用单应矩阵。"
            },
            {
                "question": "相机内参通常不包括哪一项？",
                "difficulty": "中",
                "options": [
                    "物体真实类别",
                    "焦距",
                    "主点",
                    "像素尺度"
                ],
                "answer": 0,
                "explain": "类别属于语义标签，不是相机内参。"
            },
            {
                "question": "相机外参主要描述什么？",
                "difficulty": "中",
                "options": [
                    "相机相对世界坐标的位姿",
                    "图像压缩格式",
                    "网络训练损失",
                    "像素量化位数"
                ],
                "answer": 0,
                "explain": "外参通常包括旋转和平移。"
            },
            {
                "question": "径向畸变常见表现是什么？",
                "difficulty": "中",
                "options": [
                    "直线在图像边缘弯曲",
                    "图像自动分类",
                    "像素值全为 0",
                    "视频帧率变高"
                ],
                "answer": 0,
                "explain": "镜头畸变会使直线看起来弯曲。"
            },
            {
                "question": "双目视觉估计深度常依赖什么？",
                "difficulty": "难",
                "options": [
                    "左右图像视差",
                    "文件名长度",
                    "颜色通道数量",
                    "训练批大小"
                ],
                "answer": 0,
                "explain": "视差越大通常表示物体越近。"
            }
        ],
        "judge": [
            {
                "question": "仿射变换可以保持直线仍为直线。",
                "difficulty": "中",
                "answer": true,
                "explain": "仿射变换保持共线性。"
            },
            {
                "question": "透视投影中远处物体通常成像更小。",
                "difficulty": "易",
                "answer": true,
                "explain": "这就是近大远小。"
            },
            {
                "question": "相机标定可以估计相机内参和畸变参数。",
                "difficulty": "中",
                "answer": true,
                "explain": "标定常估计内参、外参和畸变。"
            },
            {
                "question": "单应矩阵适用于任意非刚体三维变形场景。",
                "difficulty": "难",
                "answer": false,
                "explain": "单应矩阵主要适合平面或特定相机运动条件。"
            },
            {
                "question": "双目视觉中的视差与深度估计有关。",
                "difficulty": "中",
                "answer": true,
                "explain": "深度可由基线、焦距和视差计算。"
            },
            {
                "question": "相机外参通常描述焦距和主点。",
                "difficulty": "中",
                "answer": false,
                "explain": "焦距和主点属于内参，外参描述位姿。"
            }
        ],
        "fill": [
            {
                "question": "相机外参通常包括旋转和______。",
                "difficulty": "中",
                "answer": "平移",
                "explain": "外参描述相机坐标与世界坐标的关系。"
            },
            {
                "question": "双目视觉常通过左右图像的______估计深度。",
                "difficulty": "难",
                "answer": "视差",
                "explain": "视差与深度成反比关系。"
            },
            {
                "question": "描述同一平面两视图投影关系的 3×3 矩阵称为______矩阵。",
                "difficulty": "难",
                "answer": "单应",
                "explain": "单应矩阵也称 Homography。"
            }
        ]
    },
    "deep": {
        "single": [
            {
                "question": "CNN 中卷积层的主要作用是什么？",
                "difficulty": "易",
                "options": [
                    "提取局部特征",
                    "管理文件系统",
                    "编译源代码",
                    "发送网络请求"
                ],
                "answer": 0,
                "explain": "卷积层通过局部连接和权重共享提取特征。"
            },
            {
                "question": "池化层的常见作用是什么？",
                "difficulty": "易",
                "options": [
                    "降低特征图尺寸",
                    "增加图像原始分辨率",
                    "改变标签语义",
                    "删除训练集"
                ],
                "answer": 0,
                "explain": "池化可减少空间尺寸和计算量。"
            },
            {
                "question": "卷积神经网络中的权重共享带来什么好处？",
                "difficulty": "中",
                "options": [
                    "减少参数量",
                    "增加文件大小",
                    "必须手写所有特征",
                    "让图像无法训练"
                ],
                "answer": 0,
                "explain": "同一卷积核在不同位置复用参数。"
            },
            {
                "question": "ReLU 激活函数的常见形式是？",
                "difficulty": "中",
                "options": [
                    "max(0, x)",
                    "x^3+1",
                    "只输出 -1",
                    "随机输出字符串"
                ],
                "answer": 0,
                "explain": "ReLU 保留正值，把负值置 0。"
            },
            {
                "question": "数据增强在视觉训练中的作用是？",
                "difficulty": "中",
                "options": [
                    "增加样本多样性，提高泛化",
                    "删除测试集",
                    "固定所有参数",
                    "让标签随机错误"
                ],
                "answer": 0,
                "explain": "翻转、裁剪、颜色扰动等可提升泛化。"
            },
            {
                "question": "目标检测模型通常需要预测什么？",
                "difficulty": "易",
                "options": [
                    "类别和边界框",
                    "只预测文件名",
                    "只预测图像宽度",
                    "只预测训练时间"
                ],
                "answer": 0,
                "explain": "检测同时解决分类和定位。"
            },
            {
                "question": "语义分割的输出通常是什么？",
                "difficulty": "中",
                "options": [
                    "每个像素的类别",
                    "整张图一个类别",
                    "文件压缩率",
                    "相机快门声"
                ],
                "answer": 0,
                "explain": "语义分割是像素级分类。"
            },
            {
                "question": "迁移学习在视觉任务中常怎么使用？",
                "difficulty": "中",
                "options": [
                    "用预训练模型初始化再微调",
                    "完全不使用任何数据",
                    "只改变图片文件名",
                    "关闭损失函数"
                ],
                "answer": 0,
                "explain": "ImageNet 预训练模型常用于下游任务。"
            }
        ],
        "judge": [
            {
                "question": "CNN 的卷积层可以自动学习图像特征。",
                "difficulty": "易",
                "answer": true,
                "explain": "卷积核参数通过训练学习。"
            },
            {
                "question": "池化层通常会增大特征图空间尺寸。",
                "difficulty": "易",
                "answer": false,
                "explain": "池化一般降低尺寸。"
            },
            {
                "question": "数据增强可以在一定程度上缓解过拟合。",
                "difficulty": "中",
                "answer": true,
                "explain": "增强能增加训练样本变化。"
            },
            {
                "question": "目标检测只需要输出类别，不需要位置。",
                "difficulty": "易",
                "answer": false,
                "explain": "检测必须定位目标。"
            },
            {
                "question": "语义分割会区分同一类别中的不同实例。",
                "difficulty": "中",
                "answer": false,
                "explain": "语义分割不区分实例，实例分割才区分。"
            },
            {
                "question": "迁移学习常用于训练数据较少的视觉任务。",
                "difficulty": "中",
                "answer": true,
                "explain": "预训练特征可降低从零训练需求。"
            }
        ],
        "fill": [
            {
                "question": "CNN 的中文常称为______神经网络。",
                "difficulty": "易",
                "answer": "卷积",
                "explain": "CNN 是 Convolutional Neural Network。"
            },
            {
                "question": "目标检测通常输出类别和______框。",
                "difficulty": "易",
                "answer": "边界",
                "explain": "边界框用于描述目标位置。"
            },
            {
                "question": "用预训练模型初始化并在新任务上训练，常称为______学习。",
                "difficulty": "中",
                "answer": "迁移",
                "explain": "迁移学习把已有知识迁移到新任务。"
            }
        ]
    },
    "eval": {
        "single": [
            {
                "question": "分类准确率的含义是什么？",
                "difficulty": "易",
                "options": [
                    "正确分类样本占全部样本比例",
                    "错误样本占正样本比例",
                    "目标框面积之和",
                    "图像像素平均值"
                ],
                "answer": 0,
                "explain": "准确率=正确数/总数。"
            },
            {
                "question": "精确率 Precision 关注什么？",
                "difficulty": "中",
                "options": [
                    "预测为正的样本中有多少是真的正",
                    "所有真实正样本有多少被找出",
                    "图像有多少像素",
                    "边界框有多大"
                ],
                "answer": 0,
                "explain": "Precision=TP/(TP+FP)。"
            },
            {
                "question": "召回率 Recall 关注什么？",
                "difficulty": "中",
                "options": [
                    "真实正样本中有多少被找出",
                    "预测为正的样本中有多少是真的正",
                    "图像亮度是否变大",
                    "模型参数是否最多"
                ],
                "answer": 0,
                "explain": "Recall=TP/(TP+FN)。"
            },
            {
                "question": "IoU 用于衡量什么？",
                "difficulty": "易",
                "options": [
                    "两个区域的重叠程度",
                    "训练速度",
                    "图像通道数",
                    "颜色饱和度"
                ],
                "answer": 0,
                "explain": "IoU=交集面积/并集面积。"
            },
            {
                "question": "目标检测中 mAP 是什么类型的指标？",
                "difficulty": "中",
                "options": [
                    "综合检测精度指标",
                    "图像压缩指标",
                    "相机焦距指标",
                    "像素亮度指标"
                ],
                "answer": 0,
                "explain": "mAP 是 mean Average Precision。"
            },
            {
                "question": "混淆矩阵常用于分析什么任务？",
                "difficulty": "易",
                "options": [
                    "分类结果",
                    "图像旋转角",
                    "相机畸变",
                    "文件读写速度"
                ],
                "answer": 0,
                "explain": "混淆矩阵展示各类别预测与真实的对应关系。"
            },
            {
                "question": "若两个边界框完全重合，则 IoU 等于多少？",
                "difficulty": "易",
                "options": [
                    "1",
                    "0",
                    "0.5",
                    "2"
                ],
                "answer": 0,
                "explain": "完全重合时交集等于并集，IoU=1。"
            },
            {
                "question": "若两个边界框没有任何重叠，则 IoU 等于多少？",
                "difficulty": "易",
                "options": [
                    "0",
                    "1",
                    "0.5",
                    "-1"
                ],
                "answer": 0,
                "explain": "无重叠时交集面积为 0。"
            }
        ],
        "judge": [
            {
                "question": "准确率在类别极不平衡时可能具有误导性。",
                "difficulty": "中",
                "answer": true,
                "explain": "多数类占比很高时，模型即使忽略少数类也可能准确率很高。"
            },
            {
                "question": "IoU 越大，两个区域重叠程度通常越高。",
                "difficulty": "易",
                "answer": true,
                "explain": "IoU 最大为 1。"
            },
            {
                "question": "召回率越高表示漏检通常越少。",
                "difficulty": "中",
                "answer": true,
                "explain": "召回率高说明更多真实正样本被找出。"
            },
            {
                "question": "Precision 和 Recall 永远完全相同。",
                "difficulty": "易",
                "answer": false,
                "explain": "二者关注点不同，数值不一定相同。"
            },
            {
                "question": "mAP 常用于目标检测模型评估。",
                "difficulty": "易",
                "answer": true,
                "explain": "mAP 是检测任务常用指标。"
            },
            {
                "question": "混淆矩阵无法显示类别之间的误分类情况。",
                "difficulty": "易",
                "answer": false,
                "explain": "混淆矩阵正是用来显示误分类分布。"
            }
        ],
        "fill": [
            {
                "question": "IoU 的中文常称为______比。",
                "difficulty": "易",
                "answer": "交并",
                "explain": "IoU=Intersection over Union。"
            },
            {
                "question": "准确率等于正确预测数量除以______数量。",
                "difficulty": "易",
                "answer": "总样本",
                "explain": "Accuracy=正确数/总数。"
            },
            {
                "question": "mAP 的英文全称中 m 表示______。",
                "difficulty": "中",
                "answer": "mean",
                "explain": "mAP 是 mean Average Precision。"
            }
        ]
    },
    "calcQuestions": [
        {
            "question": "一幅灰度图像大小为 640×480，每个像素用 8 bit 表示。试计算该图像共有多少个像素，以及未压缩存储时约占多少字节。",
            "difficulty": "中",
            "answer": "像素总数为 $640×480=307200$。\n每个像素 8 bit，即 1 byte。\n因此未压缩存储大小为 $307200×1=307200$ 字节，约为 300 KB。",
            "prompt": "图像像素数与存储量计算"
        },
        {
            "question": "给定两个目标检测框的交集面积为 40，预测框面积为 100，真实框面积为 80。试计算它们的 IoU。",
            "difficulty": "中",
            "answer": "并集面积为 $100+80-40=140$。\nIoU 为交集面积除以并集面积：$\\mathrm{IoU}=\\frac{40}{140}=\\frac{2}{7}\\approx 0.286$。",
            "prompt": "目标检测 IoU 计算"
        },
        {
            "question": "某二分类视觉模型在测试集中 TP=80，FP=20，FN=10，TN=90。试计算 Precision、Recall 和 Accuracy。",
            "difficulty": "难",
            "answer": "Precision：$\\frac{TP}{TP+FP}=\\frac{80}{80+20}=0.8$。\nRecall：$\\frac{TP}{TP+FN}=\\frac{80}{80+10}\\approx 0.889$。\nAccuracy：$\\frac{TP+TN}{TP+FP+FN+TN}=\\frac{80+90}{80+20+10+90}=0.85$。",
            "prompt": "分类评价指标计算"
        },
        {
            "question": "对一幅单通道图像做 3×3 卷积。某位置邻域为 $\\begin{bmatrix}1&2&1\\\\0&1&0\\\\2&1&2\\end{bmatrix}$，卷积核为 $\\begin{bmatrix}1&0&-1\\\\1&0&-1\\\\1&0&-1\\end{bmatrix}$。忽略卷积核翻转，试计算该位置输出值。",
            "difficulty": "难",
            "answer": "按对应位置相乘再求和：\n$1×1+2×0+1×(-1)+0×1+1×0+0×(-1)+2×1+1×0+2×(-1)$\n$=1+0-1+0+0+0+2+0-2=0$。\n因此该位置输出值为 0。",
            "prompt": "二维卷积计算"
        },
        {
            "question": "一幅 1024×768 的 24 位 RGB 彩色图像，未压缩时占用多少字节？合多少 MiB？",
            "difficulty": "中",
            "answer": "每个像素 24 bit = 3 byte。\n像素数为 1024×768 = 786432。\n存储量为 786432×3 = 2359296 字节。\n换算为 MiB：2359296 ÷ 1048576 = 2.25 MiB。",
            "prompt": "彩色图像存储量计算"
        },
        {
            "question": "一幅 4×4 的灰度图像，灰度级 0、1、2、3 的像素数分别为 2、6、6、2。若做直方图均衡化并映射到 0~255，求各灰度级的新值（四舍五入）。",
            "difficulty": "难",
            "answer": "总像素数为 16。\n累积分布 CDF：\n灰度 0：2/16 = 0.125；\n灰度 1：(2+6)/16 = 8/16 = 0.5；\n灰度 2：(2+6+6)/16 = 14/16 = 0.875；\n灰度 3：16/16 = 1。\n按 s = round(CDF × 255) 映射：\n0 → 32，1 → 128，2 → 223，3 → 255。",
            "prompt": "直方图均衡化计算"
        },
        {
            "question": "输入特征图尺寸为 32×32，卷积核 3×3，步幅 stride=1，padding=1；随后接步幅为 2 的 2×2 最大池化（无 padding）。求卷积层和池化层的输出尺寸。",
            "difficulty": "中",
            "answer": "卷积输出尺寸：(32 + 2×1 - 3) ÷ 1 + 1 = 32，故为 32×32。\n最大池化输出尺寸：(32 - 2) ÷ 2 + 1 = 16，故为 16×16。\n若卷积不加 padding，则输出为 (32-3)÷1+1 = 30×30；可见 padding 用于保持边界尺寸。",
            "prompt": "卷积与池化输出尺寸计算"
        },
        {
            "question": "对 3×3 邻域 [[10,12,11],[200,13,14],[15,16,17]] 分别做 3×3 均值滤波和中值滤波，求中心像素输出。",
            "difficulty": "中",
            "answer": "均值滤波：所有像素之和为 10+12+11+200+13+14+15+16+17 = 308，输出 308 ÷ 9 ≈ 34.2。\n中值滤波：排序得 10, 11, 12, 13, 14, 15, 16, 17, 200，中位数为第 5 个值 13。\n可见中值滤波能抑制孤立的极端亮/暗点，而均值滤波会把它扩散到邻域。",
            "prompt": "均值与中值滤波计算"
        },
        {
            "question": "用 Sobel 算子计算下列 3×3 邻域中心像素的梯度幅值和方向（Gx 为右列减左列，Gy 为下行减上行）：[[10,10,10],[10,100,100],[10,100,100]]。",
            "difficulty": "难",
            "answer": "右列之和为 10+100+100 = 210，左列之和为 10+10+10 = 30，故 Gx = 180。\n下行之和为 10+100+100 = 210，上行之和为 10+10+10 = 30，故 Gy = 180。\n梯度幅值 = √(180² + 180²) = 180√2 ≈ 254.6。\n梯度方向 = arctan(Gy/Gx) = arctan(1) = 45°。",
            "prompt": "Sobel 梯度幅值与方向计算"
        },
        {
            "question": "某检测器在测试集上 TP=45，FP=15，FN=30。求 Precision、Recall 和 F1 值。",
            "difficulty": "中",
            "answer": "Precision = 45 ÷ (45+15) = 0.75。\nRecall = 45 ÷ (45+30) = 0.6。\nF1 = 2×P×R ÷ (P+R) = 2×0.75×0.6 ÷ 1.35 ≈ 0.667。\nF1 是精确率与召回率的调和平均，偏向两者中较小的一个。",
            "prompt": "F1 值计算"
        },
        {
            "question": "三分类任务的混淆矩阵（行表示真实类别、列表示预测类别）为 [[50,5,5],[4,40,6],[3,2,45]]。求总体准确率以及第 3 类的召回率。",
            "difficulty": "难",
            "answer": "样本总数 = 50+5+5+4+40+6+3+2+45 = 160。\n预测正确的样本数 = 50+40+45 = 135。\nAccuracy = 135 ÷ 160 = 0.84375。\n第 3 类真实样本数为 3+2+45 = 50，其中正确预测 45 个，故第 3 类 Recall = 45 ÷ 50 = 0.9。",
            "prompt": "混淆矩阵与召回率计算"
        },
        {
            "question": "双目立体视觉中，基线距离 B=0.1 m，相机焦距 f=500 像素，某点左右图像视差 d=20 像素。求该点到相机的深度 Z。",
            "difficulty": "难",
            "answer": "三角测量关系为 Z = f×B ÷ d。\n代入得 Z = 500×0.1 ÷ 20 = 2.5 m。\n视差越大深度越小，视差为 0 时对应无穷远点。",
            "prompt": "双目视觉深度计算"
        },
        {
            "question": "把一幅 4×4 图像用最近邻插值放大到 8×8（放大倍数 2）。求目标图像像素 (x′=5, y′=3) 对应的源图像坐标。",
            "difficulty": "中",
            "answer": "最近邻插值按源坐标 = 目标坐标 ÷ 缩放倍数取整：\nx = floor(5 ÷ 2) = 2，y = floor(3 ÷ 2) = 1。\n因此对应源图像坐标 (2, 1)，其灰度直接复制到目标位置。",
            "prompt": "最近邻插值坐标计算"
        },
        {
            "question": "输入特征图为 32×32×3，使用 16 个 3×3 卷积核，padding=1，stride=1（每个卷积核带 1 个偏置）。求卷积层输出尺寸和可训练参数总数。",
            "difficulty": "难",
            "answer": "输出空间尺寸：(32 + 2×1 - 3) ÷ 1 + 1 = 32，通道数等于卷积核个数 16，故输出为 32×32×16。\n单个卷积核参数数 = 3×3×3 + 1 = 28。\n总参数数 = 16×28 = 448。\n可见权重共享使参数量远小于同规模全连接层。",
            "prompt": "卷积层输出与参数量计算"
        },
        {
            "question": "一幅 1024×768 的 24 位 RGB 图像原始大小为 2359296 字节，经 JPEG 压缩后为 180000 字节。求压缩比和节省的存储空间比例（保留两位小数）。",
            "difficulty": "中",
            "answer": "压缩比 = 原始数据 ÷ 压缩后数据 = 2359296 ÷ 180000 ≈ 13.11，即约 13.11:1。\n节省比例 = (2359296 - 180000) ÷ 2359296 ≈ 0.9237，即约 92.37%。\nJPEG 属于有损压缩，节省空间的同时会引入一定信息损失。",
            "prompt": "图像压缩比计算"
        },
        {
            "question": "对灰度图像做线性灰度拉伸，把原灰度范围 [40, 160] 映射到 [0, 255]。原灰度值为 100 的像素输出是多少（四舍五入）？",
            "difficulty": "中",
            "answer": "线性映射公式：g = (f - 40) ÷ (160 - 40) × 255。\n代入 f = 100：g = (100 - 40) ÷ 120 × 255 = 60 ÷ 120 × 255 = 127.5。\n四舍五入后输出 128。\n低于 40 的像素被截为 0，高于 160 的像素被截为 255。",
            "prompt": "线性灰度拉伸计算"
        },
        {
            "question": "二值图像为两行三列：第一行 1 0 1，第二行 0 1 0。分别按 4-邻接和 8-邻接统计连通域个数。",
            "difficulty": "中",
            "answer": "三个值为 1 的像素分别位于 (0,0)、(0,2)、(1,1)。\n4-邻接只考虑上下左右：(0,0) 与 (1,1) 只对角相邻，(0,2) 与 (1,1) 也只对角相邻，因此互不连通，共 3 个连通域。\n8-邻接把对角线也算作相邻，三个像素通过 (1,1) 连成一体，共 1 个连通域。\n可见连通域个数依赖于邻接定义。",
            "prompt": "连通域与邻接关系计算"
        },
        {
            "question": "用双线性插值求 2×2 图像中坐标 (0.5, 0.25) 处的灰度值。已知 (0,0)=10，(1,0)=20，(0,1)=30，(1,1)=40。",
            "difficulty": "中",
            "answer": "双线性插值公式：f(x,y) = f(0,0)(1-x)(1-y) + f(1,0)x(1-y) + f(0,1)(1-x)y + f(1,1)xy。\n代入 x=0.5、y=0.25：\n10×0.5×0.75 = 3.75；20×0.5×0.75 = 7.5；30×0.5×0.25 = 3.75；40×0.5×0.25 = 5。\n总和为 3.75+7.5+3.75+5 = 20，故该点灰度值为 20。",
            "prompt": "双线性插值计算"
        },
        {
            "question": "3×3 高斯卷积核的未归一化形式为 [[1,2,1],[2,4,2],[1,2,1]]。求归一化后的核，并计算它在 3×3 图像块 [[10,20,10],[20,30,20],[10,20,10]] 中心的输出。",
            "difficulty": "中",
            "answer": "核元素总和为 1+2+1+2+4+2+1+2+1 = 16，归一化核为 [[1/16,2/16,1/16],[2/16,4/16,2/16],[1/16,2/16,1/16]]。\n逐点相乘求和：10×1 + 20×2 + 10×1 + 20×2 + 30×4 + 20×2 + 10×1 + 20×2 + 10×1 = 300。\n输出为 300 ÷ 16 = 18.75。\n中心原值为 30，滤波后被邻域的较低灰度拉低，体现了高斯滤波的平滑作用。",
            "prompt": "高斯卷积核与滤波计算"
        },
        {
            "question": "一路 640×480 的 8 位灰度视频以 30 帧/秒传输，求未压缩时的码率（ Mbps，1 Mbps = 10^6 bit/s）以及连续传输 10 秒产生的数据量（ MiB）。",
            "difficulty": "中",
            "answer": "每帧像素数：640×480 = 307200；每帧位数：307200×8 = 2457600 bit。\n码率：2457600×30 = 73728000 bit/s = 73.728 Mbps。\n10 秒数据量（字节）：73728000÷8×10 = 92160000 字节。\n换算为 MiB：92160000 ÷ 1048576 ≈ 87.89 MiB。\n可见未压缩视频数据量很大，实际系统必须做视频压缩。",
            "prompt": "视频码率与存储量计算"
        }
    ],
    "combined": [
        {
            "question": "请简述一个传统计算机视觉处理流程",
            "difficulty": "难",
            "answer": "【传统视觉流程】\n1. 图像采集：通过相机或数据集获取图像；\n2. 预处理：灰度化、去噪、归一化、增强等；\n3. 特征提取：提取边缘、角点、纹理、颜色直方图等特征；\n4. 特征匹配或建模：根据任务进行匹配、分类、检测或几何估计；\n5. 后处理与评估：使用阈值、形态学、RANSAC 或评价指标得到最终结果。"
        },
        {
            "question": "请简述 Canny 边缘检测的主要步骤",
            "difficulty": "难",
            "answer": "【Canny 边缘检测】\n1. 使用高斯滤波平滑图像，降低噪声；\n2. 计算图像梯度幅值和方向；\n3. 进行非极大值抑制，细化边缘；\n4. 使用双阈值区分强边缘、弱边缘和非边缘；\n5. 通过边缘连接保留与强边缘相连的弱边缘。"
        },
        {
            "question": "请比较图像分类、目标检测和图像分割的区别",
            "difficulty": "难",
            "answer": "【三类任务区别】\n1. 图像分类：判断整张图像属于哪个类别，输出通常是类别标签；\n2. 目标检测：判断图像中有哪些目标，并给出类别和边界框；\n3. 图像分割：对像素或区域进行分类，输出更细粒度的空间掩码；\n4. 空间精度从分类到检测再到分割逐步提高，标注成本也通常更高。"
        },
        {
            "question": "请简述卷积神经网络适合图像任务的原因",
            "difficulty": "难",
            "answer": "【CNN 适合图像的原因】\n1. 局部连接能利用图像局部邻域结构；\n2. 权重共享减少参数量，提高计算效率；\n3. 多层卷积可以从边缘、纹理逐步学习到语义特征；\n4. 池化或步幅卷积能降低空间尺寸并增强一定平移鲁棒性；\n5. 端到端训练减少手工设计特征的依赖。"
        },
        {
            "question": "请简述相机标定的目的和常见参数",
            "difficulty": "难",
            "answer": "【相机标定】\n1. 目的：建立三维世界点与二维图像点之间的成像关系；\n2. 内参：焦距、主点、像素尺度等相机内部参数；\n3. 外参：相机相对世界坐标系的旋转和平移；\n4. 畸变参数：描述镜头带来的径向或切向畸变；\n5. 应用：三维重建、测量、位姿估计和增强现实。"
        },
        {
            "question": "请简述目标检测中 IoU 的含义和作用",
            "difficulty": "难",
            "answer": "【IoU 含义与作用】\n1. IoU 是交并比，等于两个区域交集面积除以并集面积；\n2. 在目标检测中常用于衡量预测框与真实框的重叠程度；\n3. IoU 越接近 1，说明位置预测越准确；\n4. 评估时常设置 IoU 阈值判断预测框是否为正确检测；\n5. IoU 也是 mAP 等检测指标计算的重要基础。"
        },
        {
            "question": "请简述形态学腐蚀、膨胀、开运算和闭运算的作用",
            "difficulty": "难",
            "answer": "【形态学操作】\n1. 腐蚀：收缩前景区域，可去除小前景噪声；\n2. 膨胀：扩张前景区域，可连接断裂区域或填补小空洞；\n3. 开运算：先腐蚀后膨胀，常用于去除小噪声并保持主体形状；\n4. 闭运算：先膨胀后腐蚀，常用于填补小孔洞和连接近邻区域；\n5. 操作效果受结构元素形状和大小影响。"
        },
        {
            "question": "请简述特征匹配和 RANSAC 在图像拼接中的作用",
            "difficulty": "难",
            "answer": "【图像拼接中的作用】\n1. 关键点检测：在两幅图像中找到稳定局部点；\n2. 描述子提取：用向量或二进制串描述关键点邻域；\n3. 特征匹配：根据描述子距离找到候选对应点；\n4. RANSAC：剔除错误匹配，鲁棒估计单应矩阵；\n5. 图像变换与融合：按估计几何关系对齐图像并融合。"
        },
        {
            "question": "请简述图像增强与图像复原的区别",
            "difficulty": "难",
            "answer": "【增强与复原的区别】\n1. 目标不同：增强强调主观视觉效果的改善，让图像更便于观察或后续处理；复原则依据退化模型尽可能恢复原始场景；\n2. 依据不同：增强多靠经验性变换，如直方图均衡、锐化、对比度拉伸；复原通常需要已知或估计退化函数与噪声模型；\n3. 评价标准不同：增强效果常带主观性，复原可用客观误差或保真度衡量；\n4. 联系：两者都常作为预处理步骤，实际系统中也经常组合使用。"
        },
        {
            "question": "请比较固定阈值、Otsu 阈值和自适应阈值分割的适用场景",
            "difficulty": "难",
            "answer": "【三种阈值方法比较】\n1. 固定阈值：实现最简单，适合光照均匀、目标与背景灰度差异稳定的图像；\n2. Otsu 法：由类间方差最大自动确定全局阈值，适合双峰直方图、整体光照均匀的图像；\n3. 自适应阈值：按局部邻域计算阈值，适合光照不均、阴影明显的图像；\n4. 三者计算复杂度依次提高，选择时要权衡光照变化程度与实时性要求。"
        },
        {
            "question": "请简述训练视觉模型时过拟合的表现与常见缓解方法",
            "difficulty": "难",
            "answer": "【过拟合及缓解】\n1. 表现：训练集准确率高而验证集、测试集明显偏低，泛化能力差；\n2. 数据层面：增加训练样本、做翻转裁剪颜色扰动等数据增强、保证训练与测试分布一致；\n3. 模型层面：加入正则化、Dropout、减小模型容量、使用早停；\n4. 训练策略：用预训练模型迁移学习、冻结浅层、减小学习率或采用更合适的学习率调度；\n5. 评估：用验证集而非训练集监控训练过程，必要时做交叉验证。"
        },
        {
            "question": "请简述语义分割与实例分割的区别及典型应用",
            "difficulty": "难",
            "answer": "【语义分割与实例分割】\n1. 语义分割对每个像素赋予类别标签，但不区分同类别中的不同个体；\n2. 实例分割既要给出像素级类别，也要区分同类别中的不同实例；\n3. 实例分割常在以检测为基础的框架上增加掩码分支，标注成本也更高；\n4. 应用：语义分割常用于道路区域、病灶区域划分；实例分割常用于车辆与行人计数、细胞计数等需要区分个体的场景。"
        },
        {
            "question": "请比较 SIFT 与 ORB 局部特征的差异",
            "difficulty": "难",
            "answer": "【SIFT 与 ORB 比较】\n1. 关键点检测：SIFT 在尺度空间寻找极值，ORB 基于 FAST 角点并引入图像金字塔；\n2. 描述子：SIFT 是浮点向量，ORB 是带方向补偿的二进制串；\n3. 匹配距离：SIFT 常用欧氏距离，ORB 常用汉明距离，计算更快；\n4. 特性权衡：SIFT 的尺度与旋转鲁棒性更强，ORB 速度快、适合实时和资源受限场景；\n5. ORB 可自由使用，SIFT 早期受专利限制，如今专利已过期。"
        },
        {
            "question": "请说明数据增强在分类与分割任务中的差异与注意事项",
            "difficulty": "难",
            "answer": "【数据增强的差异与注意点】\n1. 分类任务常用翻转、旋转、裁剪、颜色抖动，只需保证图像整体标签不变；\n2. 分割任务要求图像与掩码做完全相同的几何变换，否则像素级标注对不齐；\n3. 颜色扰动通常只作用于图像，不应改变掩码中的类别编号；\n4. 某些变换会改变语义，例如数字识别中翻转 6/9、医学图像中翻转左右标记，需谨慎或禁用；\n5. 增强强度过大会引入分布偏移，应依据验证集效果确定合适幅度。"
        },
        {
            "question": "请简述评价目标检测模型时除 mAP 外还应关注哪些方面",
            "difficulty": "难",
            "answer": "【目标检测的综合评价】\n1. 速度：FPS 或单帧耗时，决定能否实时部署；\n2. 模型规模：参数量与存储大小，影响端侧部署；\n3. 不同 IoU 阈值下的表现：高阈值更能反映定位精度；\n4. 分场景指标：小目标、遮挡目标、稀有类别的 AP，避免总体指标掩盖短板；\n5. 误检与漏检的权衡：依据 Precision-Recall 曲线或业务对漏检、误检的容忍度选择工作点。"
        },
        {
            "question": "请简述均值滤波与高斯滤波的区别",
            "difficulty": "中",
            "answer": "【均值滤波与高斯滤波】\n1. 均值滤波对邻域内所有像素等权平均，实现简单；\n2. 高斯滤波按高斯函数加权，离中心越近权重越大，平滑时更能保持整体结构；\n3. 两者都能抑制随机噪声，但都会不同程度模糊边缘；\n4. 高斯核可分离，二维卷积能拆成两个一维卷积，计算效率更高。"
        },
        {
            "question": "请简述图像金字塔及其在多尺度视觉任务中的作用",
            "difficulty": "中",
            "answer": "【图像金字塔】\n1. 图像金字塔是对同一图像逐层下采样得到的一系列分辨率递减的图像集合；\n2. 高斯金字塔用于平滑并缩小尺度，拉普拉斯金字塔可保存层间差异以重建图像；\n3. 在特征匹配、目标检测等任务中，多尺度表示使算法能同时适应大目标和小目标；\n4. 代价是计算量与显存增加，需要在尺度数量和实时性之间权衡。"
        },
        {
            "question": "请简述卷积操作中 padding 与 stride 的作用",
            "difficulty": "中",
            "answer": "【padding 与 stride】\n1. padding 在输入边界补零，可保持输出尺寸、避免边缘信息在逐层卷积中过快丢失；\n2. stride 控制卷积核滑动步长，步幅越大输出尺寸越小、计算量越低；\n3. 输出尺寸由输入尺寸、核大小、padding 与 stride 共同决定；\n4. 实际设计中常用 padding 保持尺寸、用 stride 或池化做下采样，兼顾空间分辨率与计算成本。"
        },
        {
            "question": "请简述迁移学习在小样本图像任务中的价值",
            "difficulty": "中",
            "answer": "【迁移学习的价值】\n1. 预训练模型已在大规模数据上学到边缘、纹理等通用底层特征，可直接复用；\n2. 在小样本任务上，只需微调高层或分类头，收敛更快、对数据量的要求更低；\n3. 即使源域与目标域有差异，浅层特征通常仍有一定通用性；\n4. 需要注意源域与目标域差异过大时的负迁移，可通过冻结浅层、减小学习率来缓解。"
        },
        {
            "question": "请简述非极大值抑制（NMS）在目标检测中的作用",
            "difficulty": "中",
            "answer": "【非极大值抑制的作用】\n1. 检测器常对同一目标产生多个高度重叠的候选框，NMS 用于去除冗余框；\n2. 基本流程是按置信度排序，保留得分最高的框，并删除与其 IoU 超过阈值的其他框，重复至无剩余框；\n3. IoU 阈值过小会误删相邻目标的框，过大则会留下重复框；\n4. NMS 通常作为检测后处理步骤，直接影响最终输出的精度与速度。"
        }
    ]
};
