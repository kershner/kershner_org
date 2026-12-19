import json
from re import escape

from django import forms
from django.conf import settings
from django.contrib.admin.options import IncorrectLookupParameters
from django.contrib.admin.utils import flatten
from django.contrib.admin.widgets import AutocompleteMixin, RelatedFieldWidgetWrapper
from django.core.exceptions import FieldDoesNotExist, PermissionDenied, ValidationError
from django.db import models
from django.db.models.functions import Cast, Coalesce
from django.db.models.lookups import IRegex, Regex
from django.http import HttpResponseNotAllowed, JsonResponse
from django.template.loader import render_to_string
from django.urls import path


FILTER_PARAM = "advanced_filter"


class Empty(models.Lookup):
    prepare_rhs = False

    def as_sql(self, compiler, connection):
        if self.lhs.output_field.get_internal_type() == "ArrayField":
            lhs, params = compiler.compile(self.lhs)
            operator = "=" if self.rhs else ">"
            return f"COALESCE(CARDINALITY({lhs}), 0) {operator} 0", params

        text_field = models.TextField()
        lhs = Coalesce(Cast(self.lhs, text_field), models.Value(""), output_field=text_field)
        pattern = r"^\s*$"
        if isinstance(self.lhs.output_field, models.JSONField):
            pattern = r'^(\s*|""|\{\}|\[\]|null)$'
        sql, params = compiler.compile(Regex(lhs, pattern))
        return (sql if self.rhs else f"NOT ({sql})"), params


class AdvancedFilterMixin:
    """Add advanced filtering to a Django admin model."""

    advanced_filter_fields = ()
    advanced_filter_template = "advanced_filter/advanced_filter_modal.html"
    advanced_filter_js = ("advanced_filter/advancedFilter.js",)
    advanced_filter_css = ("advanced_filter/advanced-filter.css",)

    text_field_types = (models.CharField, models.TextField)
    comparable_field_types = (
        models.IntegerField,
        models.FloatField,
        models.DecimalField,
        models.DateField,
        models.TimeField,
    )
    relation_field_types = (models.ForeignKey, models.ManyToManyField)

    @property
    def media(self):
        suffix = "" if settings.DEBUG else ".min"
        return super().media + forms.Media(
            js=(
                f"admin/js/vendor/jquery/jquery{suffix}.js",
                f"admin/js/vendor/select2/select2.full{suffix}.js",
                "admin/js/jquery.init.js",
                "admin/js/autocomplete.js",
                *self.advanced_filter_js,
            ),
            css={
                "screen": (
                    f"admin/css/vendor/select2/select2{suffix}.css",
                    "admin/css/autocomplete.css",
                    *self.advanced_filter_css,
                ),
            },
        )

    def get_urls(self):
        opts = self.model._meta
        return [
            path(
                "advanced-filter/",
                self.admin_site.admin_view(self.advanced_filter_view),
                name=f"{opts.app_label}_{opts.model_name}_advanced_filter",
            ),
            *super().get_urls(),
        ]

    def has_advanced_filter_permission(self, request):
        return self.has_view_permission(request)

    def advanced_filter_view(self, request):
        if not self.has_advanced_filter_permission(request):
            raise PermissionDenied
        if request.method != "GET":
            return HttpResponseNotAllowed(["GET"])
        return JsonResponse(self.get_advanced_filter_config(request))

    def get_changelist(self, request, **kwargs):
        base_changelist = super().get_changelist(request, **kwargs)

        class AdvancedFilterChangeList(base_changelist):
            def get_filters_params(self, params=None):
                lookup_params = super().get_filters_params(params)
                lookup_params.pop(FILTER_PARAM, None)
                return lookup_params

            def get_queryset(self, request, *args, **kwargs):
                queryset = super().get_queryset(request, *args, **kwargs)
                if FILTER_PARAM in request.GET:
                    return self.model_admin.apply_advanced_filters(request, queryset)
                return queryset

        return AdvancedFilterChangeList

    def get_advanced_filter_field_names(self, request):
        return self.advanced_filter_fields or flatten(self.get_fields(request))

    def _advanced_filter_field_specs(self, request):
        for name in self.get_advanced_filter_field_names(request):
            try:
                field = self.model._meta.get_field(name)
            except FieldDoesNotExist:
                continue
            if field.name != name or (field.auto_created and not field.concrete):
                continue
            lookups = self.get_advanced_filter_lookups(field)
            if lookups:
                yield name, field, lookups

    def get_advanced_filter_config(self, request):
        field_specs = self._advanced_filter_fields(request)
        try:
            selected = self._get_advanced_filters(request, field_specs)
        except IncorrectLookupParameters:
            selected = {}
        fields = []
        for name, (field, lookups) in field_specs.items():
            form_field = self.get_advanced_filter_form_field(request, field)
            if form_field is None:
                continue
            fields.append({
                "name": name,
                "label": str(form_field.label or field.verbose_name or name),
                "html": self.render_advanced_filter_widget(field, form_field.widget, selected.get(name)),
                "lookups": lookups,
                "field_type": field.get_internal_type(),
            })
        return {
            "html": render_to_string(self.advanced_filter_template, request=request),
            "fields": fields,
            "query_param": FILTER_PARAM,
        }

    def render_advanced_filter_widget(self, field, widget, selected_filter):
        attrs = {"id": f"af_{field.name}"}
        if selected_filter and isinstance(widget, AutocompleteMixin):
            lookup, value = selected_filter
            if lookup in ("exact", "in"):
                widget.allow_multiple_selected = lookup == "in"
                if lookup == "in" and isinstance(value, str):
                    value = value.split(",")
                try:
                    return widget.render(field.name, value, attrs=attrs)
                except (OverflowError, ValidationError, ValueError):
                    pass
        return widget.render(field.name, None, attrs=attrs)

    def get_advanced_filter_form_field(self, request, model_field):
        if isinstance(model_field, models.BooleanField):
            return forms.ChoiceField(choices=(("True", "True"), ("False", "False")))
        if model_field.choices:
            return forms.ChoiceField(choices=model_field.get_choices(include_blank=False))
        if isinstance(model_field, self.relation_field_types):
            form_field = self.formfield_for_dbfield(model_field, request=request)
            if form_field is not None:
                if isinstance(form_field.widget, RelatedFieldWidgetWrapper):
                    form_field.widget = form_field.widget.widget
                if isinstance(form_field.widget, AutocompleteMixin):
                    related_admin = self.admin_site._registry.get(model_field.remote_field.model)
                    if related_admin is None or not related_admin.has_view_permission(request):
                        return forms.CharField()
                form_field.widget.is_required = False
                return form_field
        if isinstance(model_field, models.DateTimeField):
            return forms.DateTimeField(widget=forms.DateTimeInput(attrs={"type": "datetime-local"}))
        if isinstance(model_field, models.DateField):
            return forms.DateField(widget=forms.DateInput(attrs={"type": "date"}))
        if isinstance(model_field, models.TimeField):
            return forms.TimeField(widget=forms.TimeInput(attrs={"type": "time"}))
        return forms.CharField()

    def get_advanced_filter_lookups(self, model_field):
        if isinstance(model_field, models.BooleanField):
            return ["exact"]
        if model_field.get_internal_type() == "ArrayField":
            return ["af_exact", "af_in", "empty"]
        if isinstance(model_field, self.text_field_types):
            return ["exact", "in", "iexact", "contains", "icontains", "startswith",
                    "istartswith", "endswith", "iendswith", "empty"]
        if isinstance(model_field, self.comparable_field_types):
            return ["exact", "in", "gt", "gte", "lt", "lte"]
        if isinstance(model_field, (models.ManyToManyField, models.FileField, models.JSONField)):
            return ["exact", "in", "empty"]
        if isinstance(model_field, models.ForeignKey) and model_field.null:
            return ["exact", "in", "empty"]
        if isinstance(model_field, (models.ForeignKey, models.UUIDField)) or model_field.choices:
            return ["exact", "in"]
        return []

    def _advanced_filter_fields(self, request):
        return {name: (field, lookups) for name, field, lookups in self._advanced_filter_field_specs(request)}

    def _get_advanced_filters(self, request, fields):
        if FILTER_PARAM not in request.GET:
            return {}
        selected = {}
        try:
            payloads = request.GET.getlist(FILTER_PARAM)
            if len(payloads) != 1:
                raise ValueError
            filters = json.loads(payloads[0])
            if not isinstance(filters, list) or len(filters) > len(fields):
                raise ValueError
            for item in filters:
                name, lookup, value = item["field"], item["lookup"], item["value"]
                _, lookups = fields[name]
                if name in selected or lookup not in lookups:
                    raise ValueError
                if lookup == "in" and isinstance(value, list):
                    if not value or not all(isinstance(part, str) for part in value):
                        raise ValueError
                elif not isinstance(value, str) or not value:
                    raise ValueError
                selected[name] = (lookup, value)
        except (KeyError, TypeError, ValueError) as exc:
            raise IncorrectLookupParameters("Invalid advanced filter.") from exc
        return selected

    def apply_advanced_filters(self, request, queryset):
        if not self.has_advanced_filter_permission(request):
            raise PermissionDenied

        fields = self._advanced_filter_fields(request)
        filters = self._get_advanced_filters(request, fields)
        needs_distinct = False
        try:
            for name, (lookup, value) in filters.items():
                field, _ = fields[name]
                queryset = self._apply_advanced_filter(queryset, field, lookup, value)
                needs_distinct = needs_distinct or field.many_to_many is True
        except (KeyError, TypeError, ValueError, OverflowError, ValidationError) as exc:
            raise IncorrectLookupParameters("Invalid advanced filter.") from exc
        return queryset.distinct() if needs_distinct else queryset

    def _apply_advanced_filter(self, queryset, field, lookup, value):
        name = field.name
        column = models.F(name)
        if lookup == "empty":
            empty = models.BooleanField().to_python(value)
            if isinstance(field, self.relation_field_types):
                return queryset.filter(**{f"{name}__isnull": empty})
            return queryset.filter(Empty(column, empty))
        if lookup == "af_exact":
            return queryset.filter(**{name: value.split(",")})
        if lookup == "af_in":
            pattern = "|".join(escape(part) for part in value.split(","))
            return queryset.filter(IRegex(Cast(column, models.TextField()), pattern))
        if isinstance(field, models.JSONField) and isinstance(value, str):
            value = json.loads(value)
            if lookup == "in" and not isinstance(value, list):
                raise ValueError
            if lookup == "exact" and value is None:
                value = models.Value(None, output_field=field)
        elif lookup == "in" and isinstance(value, str):
            value = value.split(",")
        return queryset.filter(**{f"{name}__{lookup}": value})
