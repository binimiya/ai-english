import {
  ArrowLeft,
  BookOpen,
  Bot,
  Camera,
  Cloud,
  Database,
  FileText,
  GraduationCap,
  Info,
  Library as LibraryIcon,
  MessageSquarePlus,
  ShieldCheck,
  Smartphone,
  TriangleAlert,
} from 'lucide-react'
import type { ReactNode } from 'react'
import { useNavigate } from 'react-router-dom'
import { Card } from '../components/ui'

const LIVE_URL = 'https://vocab-camera-95d8ih854re.qoder.website'

export function Help() {
  const navigate = useNavigate()

  return (
    <div className="space-y-4">
      <header className="flex items-center gap-3 px-1">
        <button
          onClick={() => navigate(-1)}
          className="flex h-9 w-9 items-center justify-center rounded-full text-stone-400 hover:bg-stone-100"
          aria-label="返回"
        >
          <ArrowLeft size={18} />
        </button>
        <div>
          <h1 className="text-2xl font-bold tracking-tight">使用说明</h1>
          <p className="mt-0.5 text-xs text-stone-400">功能讲解 · AI 配置 · 手机同步</p>
        </div>
      </header>

      <Card className="p-4">
        <h2 className="text-sm font-semibold text-stone-700">三步就能开始背</h2>
        <ol className="mt-2 space-y-1.5 text-sm leading-6 text-stone-500">
          <li>
            <span className="font-medium text-stone-700">1. 导入</span>：拍照、粘贴文本或选 Word / PDF
          </li>
          <li>
            <span className="font-medium text-stone-700">2. 校对</span>：删掉误识别的，改拼写，补漏词
          </li>
          <li>
            <span className="font-medium text-stone-700">3. 查词保存</span>：自动抓取音标、释义、发音、例句，选词库保存
          </li>
        </ol>
      </Card>

      <Section icon={<Camera size={16} />} title="导入方式">
        <p>
          <span className="font-medium text-stone-700">拍照 / 相册</span>
          ：一次最多 6 张，正对书页、光线充足最好。使用本地 OCR（Tesseract），首次识别会下载约 4MB
          模型，之后可离线；它只认文字，不理解颜色和字体。
        </p>
        <p>
          <span className="font-medium text-stone-700">AI 精确识别</span>
          ：给一句话就能按版面筛选，例如「只识别绿色字体的单词」「只识别加粗的单词」「只识别方框里的单词」。需要电脑端和免费
          Key，配置见下一节。
        </p>
        <p>
          <span className="font-medium text-stone-700">文本 / 文档导入</span>
          ：粘贴单词或选 .txt / .md / .csv / .docx / .pdf。
        </p>
        <ul className="list-disc space-y-1 pl-4">
          <li>
            <span className="font-medium text-stone-700">保留词组</span>：每行或逗号分隔一条，条内空格不拆（1–6 个词），例如{' '}
            <code className="rounded bg-stone-100 px-1">take off, in order to</code>
            ；超过 6 个词，或整段只有空格、没有任何换行或逗号时，按单个单词拆。
            <code className="rounded bg-stone-100 px-1">sb.</code>、
            <code className="rounded bg-stone-100 px-1">sth.</code> 这类缩写各算 1 个词，
            <code className="rounded bg-stone-100 px-1">/</code>、
            <code className="rounded bg-stone-100 px-1">()</code> 等符号照原样保留，不占词数。
          </li>
          <li>
            <span className="font-medium text-stone-700">拆成单词</span>：所有内容按空格和标点拆开，适合从一段文章里捞词。
          </li>
          <li>PDF 需要是可选文字的电子版；扫描件（图片 PDF）请改用拍照。</li>
        </ul>
      </Section>

      <Section icon={<Bot size={16} />} title="AI 识别配置（免费，无需付费 API）">
        <ol className="list-decimal space-y-1 pl-4">
          <li>
            打开{' '}
            <a
              href="https://open.bigmodel.cn/"
              target="_blank"
              rel="noreferrer"
              className="text-indigo-600 underline underline-offset-2"
            >
              open.bigmodel.cn
            </a>{' '}
            注册（手机号即可），进入「API Keys」创建一个 Key 并复制。
          </li>
          <li>
            回到本应用「设置 → AI 识别」，把 Key 粘进去。服务地址和模型保持默认：
            <code className="ml-1 rounded bg-stone-100 px-1">https://open.bigmodel.cn/api/paas/v4</code>
            <code className="ml-1 rounded bg-stone-100 px-1">glm-4v-flash</code>。
          </li>
          <li>导入页选好照片后，输入要求再点「AI 识别」；结果同样可以校对。</li>
        </ol>
        <p>Key 只保存在本机浏览器；识别时照片经本机代理直接发往智谱，不经过其他服务器。</p>
        <p>免费模型有频率限制，一次传多张可能较慢或提示超限，稍等重试即可。</p>
        <p>
          想换其他兼容服务（如硅基流动）：把服务地址改成对应地址、模型改成对应模型名即可，代理只放行常见服务商与本机地址。
        </p>
      </Section>

      <Section icon={<GraduationCap size={16} />} title="复习">
        <ul className="list-disc space-y-1 pl-4">
          <li>首页显示今日待复习数量；进入「复习」开始。</li>
          <li>
            两种模式：<span className="font-medium text-stone-700">看词自评</span>
            （忘记 / 模糊 / 记得）和 <span className="font-medium text-stone-700">看义拼写</span>。
          </li>
          <li>可选复习范围：全部词库或某个词库；新词从词库中随机抽取，不按导入顺序。</li>
          <li>例句旁的小喇叭可以朗读整句，词库详情里的例句同样支持。</li>
          <li>算法为 SM-2 简化版：记得的间隔按 1 天、3 天、7 天… 逐步拉长，忘记会重排。</li>
          <li>连续多次忘记的词会进入错词本，可在词库页筛选。</li>
        </ul>
      </Section>

      <Section icon={<BookOpen size={16} />} title="作文本">
        <ul className="list-disc space-y-1 pl-4">
          <li>底部「作文」→「新建」：粘贴文本、导入 .txt / .md / .docx / .pdf，或拍照 / 相册识别；空行分段。</li>
          <li>
            原文夹带中文注释、翻译或老师旁批时，新建页可点「本地清理注释」（离线规则，去中文行、括号注释）或「AI
            提取原文」（需配置 Key，电脑端运行）。

          </li>
          <li>
            作文详情分「阅读」和「修改」两个界面：阅读看原文、点词组、逐段朗读和对照译文；修改改标题、正文和译文。
          </li>
          <li>
            配置了 AI 后，新建作文会自动标注重点词组并生成译文；也可以手动点「AI 标注」「AI 生成译文」。词组只挑不含主语、可直接套用的动 / 名 / 介 / 副词搭配（如 be curious about、in the long run），不标整句。
          </li>
          <li>
            阅读时点带虚线的词组弹出小窗：中文含义和发音；每段右上角「朗读第 N 段」逐段朗读全文。
          </li>
          <li>
            全站选中查词：电脑上用鼠标选中任意一个单词或词组后点右键，手机上直接点英文单词或点选后长按，会在点击位置弹出查词小窗，显示音标、发音、释义、例句和拓展词，点拓展词可继续查。小窗优先查本地词库，线上版也能查已收录的词；联网查新词需要电脑端运行 npm run dev。
          </li>
          <li>
            阅读页「万能句」：点「AI 提取」按「语义空心 + 语法复杂 + 位置固定 + 槽位明确」的标准，从原文剥离可跨话题复用的语法外壳，并按《万能句子总库》分类：开头 / 过渡 / 顺承 / 逻辑词 / 论据 / 论点 / 结尾 / 应用文。每条标注 S/A/B 等级、槽位数、语法点，以及拼写 / 语法 / 搭配风险。
          </li>
          <li>
            作文列表顶部有「万能句总库」：已内置《英语作文笔记》第九章的 9 组句型（开头、过渡、顺承、逻辑词、论据、论点、结尾、替换词、谚语）和《英语作文笔记2》第八章的 20 条全新写法万能句（含位置码、S/A/B 等级、槽位数、语法点、拼写风险），可按分类筛选、朗读和复制。
          </li>
          <li>
            作文列表右上角「多选」：勾选多篇后可一键提取万能句，也能批量备注（追加 / 替换 / 清除）或批量删除；详情「修改」里也能单独写备注，备注会显示在列表卡片和阅读页顶部。
          </li>
          <li>作文会随云同步一并同步（登录同一账号后手机端也能查看和修改）；导出完整备份时也会包含；删除后不可恢复。</li>
        </ul>
      </Section>

      <Section icon={<LibraryIcon size={16} />} title="词库与标签">
        <ul className="list-disc space-y-1 pl-4">
          <li>导入时可选已有词库、新建词库并打标签；词库和标签都能在词库页管理。</li>
          <li>「管理词库」里可一键导入四级或六级词库：四级 3900+ 词、六级新增 1900+ 词，各带音标和中文释义，并自动生成「四级重点 / 六级重点」。</li>
          <li>四级重点为近五年四级真题高频 705 词；六级重点取柯林斯星级 ≥2 的核心词（792 词），对应主流背单词软件的高频词单。</li>
          <li>支持搜索、多选批量删除、批量标签、批量备注和修改词条；备注会显示在列表和详情，删除会同步到其他设备（软删除）。</li>
          <li>词组（如 take off）和单词一样保存、查词、复习。</li>
        </ul>
      </Section>

      <Section icon={<Cloud size={16} />} title="云同步与手机端（推荐）">
        <p>
          结构：电脑端负责导入，数据以本机 IndexedDB 为准，开启云同步后同步到你的 Supabase
          项目（含单词、复习进度和作文）；手机用于查看和复习。
        </p>
        <ol className="list-decimal space-y-1 pl-4">
          <li>
            手机浏览器打开线上地址：
            <a href={LIVE_URL} className="break-all text-indigo-600 underline underline-offset-2">
              {LIVE_URL}
            </a>
            （换过部署地址则以实际网址为准）。
          </li>
          <li>电脑端「设置 → 云同步」注册或登录账号；手机端在同一个位置登录同一账号。</li>
          <li>
            同步时机：登录后、打开网站、网络恢复、复习结束时自动同步；也可以在设置里点「立即同步」。冲突按 updatedAt
            较新的一方为准，删除也会同步。
          </li>
        </ol>
        <p>
          没有云同步时，也可以用同一 Wi-Fi 访问电脑上的开发服务（手机打开{' '}
          <code className="rounded bg-stone-100 px-1">http://电脑IP:5173</code>
          ），记得放行防火墙。
        </p>
        <p>
          想自己搭云端：在 supabase.com 建免费项目 → SQL Editor 整段执行项目里的{' '}
          <code className="rounded bg-stone-100 px-1">supabase/schema.sql</code> → 项目设置里复制 Project URL 和
          anon public key → 在项目根目录 <code className="rounded bg-stone-100 px-1">.env.local</code> 填入{' '}
          <code className="rounded bg-stone-100 px-1">VITE_SUPABASE_URL</code> 和{' '}
          <code className="rounded bg-stone-100 px-1">VITE_SUPABASE_ANON_KEY</code> → 重启 npm run dev 并重新构建部署。
        </p>
        <p className="flex items-start gap-1.5 text-xs text-amber-600">
          <TriangleAlert size={14} className="mt-0.5 shrink-0" />
          浏览器里只能使用 anon public key（可公开），不要把 service_role 密钥写进前端。
        </p>
      </Section>

      <Section icon={<ShieldCheck size={16} />} title="账号隔离（每人只能同步自己的数据）">
        <p>
          云端数据按账号隔离：每个登录账号只能读写自己的词库、单词、复习记录和作文，同一账号的多台设备可以互通；
          任何账号都看不到、也改不了别人的数据。站主账号固定为{' '}
          <code className="rounded bg-stone-100 px-1">1770393665@qq.com</code>
          ，额外拥有查看首页「修改建议」的权力。未登录的请求没有任何读写权限。
        </p>
        <ol className="list-decimal space-y-1 pl-4">
          <li>
            在 Supabase SQL Editor 整段执行项目里的{' '}
            <code className="rounded bg-stone-100 px-1">supabase/owner-lock.sql</code>
            （可重复执行，不会清空已有数据，已包含反馈箱）。
          </li>
          <li>以后要换站主账号：把脚本里 is_owner() 的邮箱改成新邮箱，再执行一次。</li>
          <li>
            重新打开网站并登录：设置 → 云同步会显示「站主账号」或「个人账号」，两者都能同步自己的数据。
          </li>
        </ol>
        <p>
          说明：页面本身是公开的，任何人都能打开；账号隔离保护的是每个人的云端数据。网站源码和部署仍然只属于你的 Qoder
          账号，只有你能修改和发布。
        </p>
      </Section>

      <Section icon={<MessageSquarePlus size={16} />} title="修改建议（反馈箱）">
        <p>
          首页底部有「修改建议」：任何使用者都可以提交意见，不需要登录；建议会存进云端反馈箱，只有站主账号登录后能看到。
        </p>
        <p>
          反馈箱需要先执行 <code className="rounded bg-stone-100 px-1">supabase/owner-lock.sql</code>
          （已包含建表语句）。站主登录后，首页的「修改建议」里会显示收到的建议、时间和填写的联系方式。
        </p>
      </Section>

      <Section icon={<Database size={16} />} title="数据与备份">
        <ul className="list-disc space-y-1 pl-4">
          <li>本地数据存放在浏览器 IndexedDB（数据库名 vocab-camera）。</li>
          <li>设置 → 导出完整备份（JSON，含发音、复习进度和作文）；也支持导出 Anki CSV。</li>
          <li>清理浏览器网站数据会清空本地词库：开了云同步可重新登录拉回，没开请定期导出备份。</li>
        </ul>
      </Section>

      <Section icon={<FileText size={16} />} title="常见问题">
        <Faq q="第一次识别很慢？" a="正在下载 OCR 模型，之后会快；AI 识别还要等网络往返。" />
        <Faq
          q="查词失败 / 未找到？"
          a="检查网络；有道接口偶发风控，可稍后点「重试失败」；词组有时词典没有收录。带 sb./sth. 的词组会自动去掉占位符再查（如 take sb./sth. away 按 take away 查）。有道没收录时会自动尝试金山词霸，再做机器翻译兜底（译文仅供理解参考）。配置了 AI 后，还可以点「AI 补全未找到的词」由 AI 生成释义和例句。"
        />
        <Faq
          q="AI 提示 API Key 无效或额度超限？"
          a="重新复制 Key（不要带空格）；免费模型有限速，少选几张或等一分钟再试。"
        />
        <Faq q="AI 按钮是灰的？" a="AI 依赖电脑端的本地代理：确认用 npm run dev 打开，并在设置里填了 Key。" />
        <Faq q="PDF 导入没有单词？" a="大概是扫描件；文档导入只能读电子版文字，图片页请用拍照识别。" />
        <Faq
          q="用线上地址导入时查词全部失败？"
          a="线上站点是纯静态页，没有本地查词代理，只用于手机查看和复习。查词导入必须在电脑上运行 npm run dev，用 http://localhost:5173 打开；改过 server/proxy.ts 后需要重启一次 npm run dev。"
        />
        <Faq
          q="电脑重启后 localhost:5173 提示拒绝连接？"
          a="本地网站由 npm run dev 在后台提供。双击桌面「打开 ai英语」会拉起托盘，自动启动服务并打开浏览器；托盘每 8 秒检测一次，离线会自动重启（十几秒内恢复），Windows 计划任务每 30 分钟再兜底一次。排查可看 logs 目录下的 dev-guard.log 和 dev.log。线上地址不受影响，随时能打开。"
        />
        <Faq q="旧版 .doc 打不开？" a="请用 Word 另存为 .docx 或 PDF 后再导入。" />
        <Faq
          q="作文没有自动标注词组或生成译文？"
          a="需要在「设置 → AI 识别」填好免费 Key，并在电脑端 npm run dev 运行。免费模型有限速，稍后点阅读页的「AI 标注」「AI 生成译文」重试即可。手机端只负责查看和复习，AI 相关操作仍在电脑端完成。"
        />
        <Faq
          q="导入四六级词库后为什么没有例句？"
          a="词表只带音标和中文释义，例句和拓展需要联网查词才有；发音按钮仍可直接朗读。词库导入不依赖本地代理，线上地址和手机端也可以用。"
        />
        <Faq
          q="别人能修改我的网站数据吗？"
          a="不能。云端数据按账号隔离：每个账号只能读写自己的词库、单词、复习记录和作文，看不到也改不了别人的数据；执行 supabase/owner-lock.sql 后按此规则生效。页面本身仍可公开访问；网站源码和部署只有你的 Qoder 账号能改。"
        />
        <Faq
          q="首页提交建议后，站主看不到？"
          a="先在 Supabase SQL Editor 执行 supabase/owner-lock.sql 创建反馈箱，然后用 1770393665@qq.com 登录并打开首页；「修改建议」下方会显示收到的建议。"
        />
        <Faq q="手机打不开局域网地址？" a="确认电脑和手机在同一网段，Windows 防火墙放行 Node.js。" />
        <Faq q="登录提示邮箱未验证？" a="到注册邮箱点验证链接，或在 Supabase 关闭邮箱验证。" />
      </Section>

      <Section icon={<Info size={16} />} title="数据来源与版权">
        <p>
          释义、音标、例句、拓展来自有道词典网页接口（非官方、免费）及 dictionaryapi.dev fallback；有道未收录时依次尝试金山词霸
          （中文释义）和 MyMemory 机器翻译（译文仅供理解）；OCR 使用 Tesseract.js 本地识别；AI 条件识别使用智谱
          GLM-4V-Flash；双语例句来自 Tatoeba（CC BY 2.0 FR）。四六级词库来自 ECDICT 开源词典（MIT）和 maoyu-vocab
          的近年四级真题高频词表（MIT）。
        </p>
        <p>以上内容版权归原始网站与词典作者所有，仅供个人学习使用，请勿公开分发或大规模抓取。</p>
      </Section>

      <p className="flex items-center justify-center gap-1.5 px-4 pb-2 text-[11px] text-stone-400">
        <Smartphone size={13} />
        手机端只用于查看和复习，导入请在电脑端完成
      </p>
    </div>
  )
}

function Section({ icon, title, children }: { icon: ReactNode; title: string; children: ReactNode }) {
  return (
    <Card className="p-4">
      <div className="flex items-center gap-1.5 text-stone-700">
        <span className="text-indigo-500">{icon}</span>
        <h2 className="text-sm font-semibold">{title}</h2>
      </div>
      <div className="mt-2 space-y-2 text-sm leading-6 text-stone-500">{children}</div>
    </Card>
  )
}

function Faq({ q, a }: { q: string; a: string }) {
  return (
    <details className="rounded-lg bg-stone-50 px-3 py-2">
      <summary className="cursor-pointer text-xs font-medium text-stone-600">{q}</summary>
      <p className="mt-1 text-xs leading-5 text-stone-500">{a}</p>
    </details>
  )
}
