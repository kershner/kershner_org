from django.contrib.admin import AdminSite, ModelAdmin

from kershner.mixins.advanced_filter import AdvancedFilterMixin


class KershnerAdminSite(AdminSite):
    def register(self, model_or_iterable, admin_class=None, **options):
        admin_class = admin_class or ModelAdmin
        if not issubclass(admin_class, AdvancedFilterMixin):
            admin_class = type(
                admin_class.__name__,
                (AdvancedFilterMixin, admin_class),
                {"__module__": admin_class.__module__},
            )
        return super().register(model_or_iterable, admin_class, **options)
