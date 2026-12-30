# PanelPace

GNOME Shell 50 顶栏监控扩展，使用 GJS、GTK 4 和 Libadwaita，支持中文和英文。

![概览](preview.png)

- **概览**显示 CPU、内存和实时网速，趋势图保留最近 60 秒的 CPU 和内存数据。
- **详细**仅在打开时每约 2 秒读取一次进程。点击列标题切换排序，支持搜索和连续滚动，按需复用列表行。应用页汇总同一应用的资源占用，选中后点击「查看进程」可查看对应的进程。切换到「进程」可按进程名或 PID 搜索。
- **结束进程**向选中的 PID 发送 SIGTERM，进程可以处理或忽略该信号。
- **强制结束**确认后发送 SIGKILL，未保存的更改会丢失。应用页只针对 GNOME 能明确归属到该应用的窗口进程，后台服务可能仍在运行。没有可操作窗口时，请在进程页核对 PID 后操作。
- **齿轮 → 通用**可设置顶栏显示和概览刷新间隔（1、2 或 5 秒）。**齿轮 → 进程**可设置默认排序和仅显示当前用户的进程。关闭全部指标后仍保留菜单入口。

以下应用及进程列表使用示例数据。

![应用](details.png)
![进程](processes.png)
![设置](settings.png)

## 安装

在项目目录运行以下命令。需要 GNOME 50、GJS、Make、gnome-extensions 和 glib-compile-schemas。运行时使用系统的 /usr/bin/gjs 和 /usr/bin/kill，无需 Python、显卡工具、管理员权限或网络。

```sh
make test
make install
```

保存工作并注销后重新登录，在扩展管理器中打开 PanelPace，或执行 `gnome-extensions enable panel-pace@taoye`。更新代码后重新安装并重新登录。仅打包可运行 `make pack`，输出位于 dist/。

## 指标与限制

- 概览异步读取 /proc。CPU 按全机计算，空闲时间包含 iowait。内存为 MemTotal 减 MemAvailable。
- 网速按实际间隔计算，优先统计有 sysfs 设备节点的网卡，没有时统计全部非回环接口。虚拟网络下可能重复统计。
- 详细页通过短时 GJS 子进程读取 /proc。进程页每行代表一个常驻内存大于零的进程。应用页使用 GNOME 窗口归属、桌面标识、应用作用域和父子关系推断当前用户的应用归属，未识别项仅在进程页可见。应用内存按进程 RSS 求和，共享页可能重复计数。进程 CPU 以单核为 100%，多线程可能超过 100%，首次采样显示横线。
- 仅允许请求结束本用户的非保护进程。发送信号前检查进程名、启动时间和用户归属。检查和发送信号分两步执行，无法完全排除极短时间内 PID 被重用的风险。

## 移除

```sh
gnome-extensions disable panel-pace@taoye
gnome-extensions uninstall panel-pace@taoye
```
