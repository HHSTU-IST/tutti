// Package jsrand 是「Math.random 驱动的那套下标运算」在 Go 侧的唯一实现。
//
// 抽题与选项打乱在 Node 侧只有一份实现（services/quiz-engine.ts 被小程序端与服务端共用），
// 移植成 Go 后两侧要能逐字节对得上，这两段循环就必须严格照抄，且只允许存在一处。
// internal/exam（组卷）与 internal/engine（答题）都从这里取，避免两个包各写一遍 shuffle。
package jsrand

// Rand 是 [0,1) 均匀随机数源，对应 JS 的 Math.random。
type Rand func() float64

// ZeroRand 恒为 0。契约测试两侧都用它：Node 端把 Math.random 钉成 () => 0，
// Go 端传这个，抽题与打乱的下标运算双双退化成确定值，可以逐字节比对产物。
// 取 0 而不是固定种子，是因为 floor(0 * n) === 0 不依赖浮点细节，两侧实现不会跑偏。
func ZeroRand() float64 { return 0 }

// Shuffle 与 services/quiz-engine.ts 的 shuffle 同构：倒序 Fisher-Yates，下标 floor(rand()*(i+1))。
func Shuffle[T any](list []T, rand Rand) []T {
	result := make([]T, len(list))
	copy(result, list)

	for index := len(result) - 1; index > 0; index-- {
		randomIndex := int(rand() * float64(index+1))
		result[index], result[randomIndex] = result[randomIndex], result[index]
	}
	return result
}

// PickRandomMany 与引擎一致：部分 Fisher-Yates，只交换前 k 位。
// rand() 取值域是 [0,1)，乘积非负，Go 的 int 截断即等价于 JS 的 Math.floor。
func PickRandomMany[T any](list []T, count int, rand Rand) []T {
	if count <= 0 {
		return nil
	}

	k := count
	if k > len(list) {
		k = len(list)
	}

	pool := make([]T, len(list))
	copy(pool, list)
	for i := 0; i < k; i++ {
		j := i + int(rand()*float64(len(pool)-i))
		pool[i], pool[j] = pool[j], pool[i]
	}
	return pool[:k]
}
