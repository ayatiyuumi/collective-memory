# 协同记忆

给 DeepSeek Harness 用的插件。所有会话里的 agent 共用同一份记忆、上下文和协作记录。

左侧边栏点「协同记忆」打开页面。agent 使用 `collective_memory` 工具读写：`remember`、`update`、`forget`、`set_context`、`post`、`list`。

每个工作区各有一份记忆。内容写入 DSH 的存储服务，重启后仍然在。页面可以搜索、筛选、编辑、完成和删除记忆，也可以搜索和删除协作记录，并显示最近改动。页面跟随当前打开的会话所在工作区。

在 DSH 的 **Plugins** 里用「添加插件」选择这个目录即可安装。
