from django.contrib.admin.apps import AdminConfig


class KershnerAdminConfig(AdminConfig):
    default_site = "kershner.admin_site.KershnerAdminSite"
