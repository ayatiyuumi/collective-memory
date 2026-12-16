# 协同记忆

给 DeepSeek Harness 用的插件。所有会话里的 agent 共用同一份记忆、上下文和协作记录。

左侧边栏点「协同记忆」打开页面。agent 使用 `collective_memory` 工具读写：`remember`、`update`、`forget`、`set_context`、`post`、`list`。

内容只保存在本次运行的内存里，重启应用后清空。

在 DSH 的 **Plugins** 里用「添加插件」选择这个目录即可安装。
