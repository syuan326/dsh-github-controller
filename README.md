# DeepSeek Harness GitHub 控制器

把 [AstrBot GitHub 控制器](https://github.com/syuan326/astrbot_plugin_github_controller) 的 18 个 GitHub REST 工具和 `/gh` 指令移植到 DeepSeek Harness `0.2.2-rc.4`。包含仓库、Issue、PR、Actions 和文件操作。工具和指令共用一个 GitHub 请求层，支持 GitHub Enterprise API 地址。

## 安装

```sh
dsh plugin --profile web add link:/absolute/path/to/dsh-github-controller
systemctl restart dsh
```

登录 Harness 后，在 **插件 → 已安装插件 → dsh-github-controller** 的配置页填写 Token、默认仓库及可选 API 地址。保存后立即生效。Token 页面不会回显；留空保存会保留现有 Token。

配置默认保存在 `$DSH_HOME/github-controller.json`（未设置 `DSH_HOME` 时为 `~/.dsh/github-controller.json`），权限为 `0600`。可用 `DSH_GITHUB_CONTROLLER_CONFIG` 指定其他路径。文件格式：

```json
{
  "github_token": "<fine-grained-token>",
  "default_repo": "owner/name",
  "api_base": "https://api.github.com",
  "request_timeout": 20,
  "page_size": 10,
  "enable_tools": true
}
```

建议给 Token 仅授予所需仓库和操作的权限。模型的每次写操作都通过 Harness 审批；`/gh` 指令由已登录的 Web 用户直接执行。关闭 `enable_tools` 后仍可用 `/gh`。

## 指令

发送 `/gh` 查看帮助。仓库参数可省略并使用 `default_repo`，也可显式写 `--repo owner/name`。读取文件等场景若路径形似 `owner/name`，推荐使用 `--repo` 消除歧义。

| 指令 | 功能 |
| --- | --- |
| `/gh whoami`、`/gh repo [owner/name]` | 查看身份和仓库 |
| `/gh new-repo <名称> [private]`、`/gh edit-repo [owner/name] key=value` | 创建或修改仓库 |
| `/gh issues`、`/gh issue`、`/gh new-issue`、`/gh comment`、`/gh close`、`/gh search` | Issue 和搜索 |
| `/gh prs`、`/gh pr`、`/gh new-pr`、`/gh merge` | PR |
| `/gh runs`、`/gh run` | Actions |
| `/gh file`、`/gh write-file` | 读取和提交文件 |

`/gh write-file` 使用固定提交说明 `chore: update <路径> via DeepSeek Harness`；需要自定义提交说明时使用模型工具 `github_put_file`。列表默认最多 10 条，可配置到 100 条。工具返回最长 6000 字符。

## 模型工具

`github_whoami`、`github_get_repo`、`github_create_repo`、`github_update_repo`、`github_search_issues`、`github_list_issues`、`github_get_issue`、`github_create_issue`、`github_comment_issue`、`github_update_issue`、`github_list_pulls`、`github_get_pull`、`github_create_pull`、`github_merge_pull`、`github_list_workflow_runs`、`github_dispatch_workflow`、`github_get_file`、`github_put_file`。

写操作包括创建或修改仓库、Issue、PR、触发工作流和写文件。`github_get_file` 对文本文件自动解码，对目录返回列表。
