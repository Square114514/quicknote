新增文件
文件	覆盖功能
backend/tests/notes.new-features.test.js
回收站、版本历史、置顶排序
backend/tests/attachments.new-features.test.js
附件上传、关联、预览鉴权、安全路径
黑盒测试（只看 HTTP 入参/出参）
笔记

鉴权 401
软删除 → 列表不可见、回收站可见
恢复 / 彻底删除 / 清空回收站
版本列表与手动保存
置顶排序
搜索 LIKE 通配符转义
越权访问拦截
附件

未登录 401
txt 上传与大小格式化
关联笔记、按 noteId 查询
临时附件列表、统计
描述更新、删除
无效 noteId 404
query token 预览文件
白盒测试（校验 DB / 磁盘 / 内部分支）
笔记

正文变更 ≤50 字且无元数据变更 → 不自动快照
正文变更 >50 字 → auto_update 版本
仅改标题 → 自动快照
软删除前 → before_delete 版本 + deleted_at + 删除日志
手动版本 version_number 递增
相同内容重复 PUT → 不重复版本
附件

恶意 file_path 无法越出 uploads
删除时同步删磁盘文件
越权无法关联/删除
批量关联计数
不支持扩展名被 multer 拒绝
运行方式

cd backend
# 仅跑新功能测试（推荐）
node --test tests/notes.new-features.test.js tests/attachments.new-features.test.js
# 或跑全部（含原有 ai/schedules；并行时可能偶发 db 初始化冲突）
npm test