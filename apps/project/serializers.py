from django.conf import settings
from .models import Project, ProjectTag, ProjectTechnology
from rest_framework import serializers


class ProjectTagSerializer(serializers.ModelSerializer):
    class Meta:
        model = ProjectTag
        fields = '__all__'


class ProjectTechnologySerializer(serializers.ModelSerializer):
    class Meta:
        model = ProjectTechnology
        fields = '__all__'


class ProjectSerializer(serializers.ModelSerializer):
    tags = ProjectTagSerializer(many=True)
    technologies = ProjectTechnologySerializer(many=True)

    def to_representation(self, instance):
        data = super().to_representation(instance)
        path = instance.image_1.name or ''
        if path.startswith('static/'):
            image_url = f"{settings.BASE_S3_URL.rstrip('/')}/{path.removeprefix('static/')}"
            request = self.context.get('request')
            data['image_1'] = request.build_absolute_uri(image_url) if request else image_url
        return data

    class Meta:
        model = Project
        fields = '__all__'
