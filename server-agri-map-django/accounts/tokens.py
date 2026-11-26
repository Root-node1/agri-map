from rest_framework_simplejwt.tokens import RefreshToken

from .serializers import get_role_for_user


class AgriRefreshToken(RefreshToken):
    """Refresh token (and its derived access token) carrying Node's claims.

    HS256 signing with SECRET_KEY is SimpleJWT's default and is unchanged.
    """

    @classmethod
    def for_user(cls, user):
        token = super().for_user(user)
        from farmers.models import CooperativeMember

        token['user_id'] = user.pk
        token['email'] = user.email or ''
        token['role'] = get_role_for_user(user)
        token['cooperative_ids'] = [
            int(pk) for pk in CooperativeMember.objects.filter(
                farmer__user=user,
            ).values_list('cooperative_id', flat=True)
        ]
        return token
