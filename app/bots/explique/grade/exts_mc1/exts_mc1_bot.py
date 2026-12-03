from app.bots.explique.grade.explique_bot import ExpliqueGradeBot


class EXTSMC1GradeBot(ExpliqueGradeBot):
    name = "Explique-EXTS-MC1"
    index = None
    course_id = 19412
    course_bot = "large-model"
    groups = ["graph-chatbot-admins", "graph-rag-vip", "explique-admins"]
