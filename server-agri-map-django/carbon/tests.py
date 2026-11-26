from django.contrib.auth import get_user_model
from django.core.cache import cache
from django.test import TestCase

from analysis.models import VegetationIndex
from carbon.models import CarbonSequestration
from fields.models import Field

User = get_user_model()


class CarbonTest(TestCase):
    def setUp(self):
        cache.clear()
        self.user = User.objects.create_user('carbonuser', 'c@e.com', 'pass')
        self.field = Field.objects.create(
            user=self.user, name='Test Field',
            geometry={'type': 'Point', 'coordinates': [0, 0]},
        )
        CarbonSequestration.objects.create(field=self.field, carbon_tons=2.3, confidence_score=0.87, methodology='ndvi_based')
        self.client.force_login(self.user)

    def test_carbon_detail_open(self):
        resp = self.client.get(f'/api/carbon/{self.field.id}/')
        self.assertEqual(resp.status_code, 200)
        self.assertIn('carbon_tons', resp.json())
        self.assertIn('confidence_score', resp.json())
        self.assertIn('methodology', resp.json())

    def test_carbon_detail_no_data(self):
        empty = Field.objects.create(user=self.user, name='Empty', geometry={'type': 'Point', 'coordinates': [1, 1]})
        resp = self.client.get(f'/api/carbon/{empty.id}/')
        self.assertEqual(resp.status_code, 404)

    def test_carbon_detail_missing_field(self):
        resp = self.client.get('/api/carbon/9999/')
        self.assertEqual(resp.status_code, 404)

    def test_create_carbon_record(self):
        resp = self.client.post(f'/api/carbon/{self.field.id}/create/', {
            'carbon_tons': 5.0,
            'confidence_score': 0.9,
            'methodology': 'soil_organic_carbon',
        }, content_type='application/json')
        self.assertEqual(resp.status_code, 201)
        self.assertEqual(CarbonSequestration.objects.count(), 2)
        self.assertAlmostEqual(resp.json()['carbon_tons'], 5.0)

    def test_create_carbon_missing_field(self):
        resp = self.client.post('/api/carbon/9999/create/', {
            'carbon_tons': 5.0,
            'confidence_score': 0.9,
            'methodology': 'soil_organic_carbon',
        }, content_type='application/json')
        self.assertEqual(resp.status_code, 404)

    def test_create_carbon_invalid_data(self):
        resp = self.client.post(f'/api/carbon/{self.field.id}/create/', {
            'carbon_tons': 'not-a-number',
            'confidence_score': 0.9,
            'methodology': 'invalid_methodology',
        }, content_type='application/json')
        self.assertEqual(resp.status_code, 400)

    def test_create_carbon_missing_fields(self):
        resp = self.client.post(f'/api/carbon/{self.field.id}/create/', {}, content_type='application/json')
        self.assertEqual(resp.status_code, 400)

    def test_carbon_stats(self):
        resp = self.client.get('/api/carbon/stats/')
        self.assertEqual(resp.status_code, 200)
        body = resp.json()
        self.assertAlmostEqual(body['total'], 2.3)
        self.assertAlmostEqual(body['totalCredits'], 2.3)

    def test_carbon_list(self):
        resp = self.client.get('/api/carbon/')
        self.assertEqual(resp.status_code, 200)
        body = resp.json()
        credits = body.get('credits', body.get('results', []))
        self.assertEqual(len(credits), 1)
        self.assertEqual(credits[0]['field_id'], self.field.id)


class CarbonCalculationTest(TestCase):
    def setUp(self):
        cache.clear()
        self.user = User.objects.create_user('carboncalc', 'cc@e.com', 'pass')
        self.field = Field.objects.create(
            user=self.user, name='Calculated Field', area_ha=2.0,
            geometry={'type': 'Point', 'coordinates': [2, 2]},
        )
        self.client.force_login(self.user)

    def test_calculates_and_persists_from_vegetation_indices(self):
        VegetationIndex.objects.create(field=self.field, ndvi=0.6, evi=0.4, date='2026-06-01')
        VegetationIndex.objects.create(field=self.field, ndvi=None, evi=0.8, date='2026-07-01')

        resp = self.client.get(f'/api/carbon/{self.field.id}/')
        self.assertEqual(resp.status_code, 200)
        body = resp.json()
        self.assertAlmostEqual(body['carbon_tons'], ((0.6 + 0.8) / 2) * 2.0 * 10 * 0.47)
        self.assertAlmostEqual(body['confidence_score'], 0.6)
        self.assertEqual(body['methodology'], 'ndvi_based')
        self.assertIn('calculated_at', body)

        record = CarbonSequestration.objects.get(field=self.field)
        self.assertAlmostEqual(record.carbon_tons, body['carbon_tons'])
        cache.clear()  # force a database read on the second GET
        second = self.client.get(f'/api/carbon/{self.field.id}/')
        self.assertEqual(second.status_code, 200)
        self.assertEqual(second.json(), body)
        self.assertEqual(CarbonSequestration.objects.count(), 1)


class CarbonJwtAccessTest(TestCase):
    def setUp(self):
        cache.clear()

    def test_django_issued_jwt_access_and_cross_user_isolation(self):
        reg = self.client.post('/api/auth/register/', {
            'email': 'jwt-carbon@e.com', 'password': 'longpass123',
        }, content_type='application/json')
        self.assertEqual(reg.status_code, 201)
        token = reg.json()['access']
        owner = User.objects.get(email='jwt-carbon@e.com')
        other = User.objects.create_user('carbon-other', 'other@e.com', 'pass')
        own_field = Field.objects.create(
            user=owner, name='Own', geometry={'type': 'Point', 'coordinates': [0, 0]},
        )
        other_field = Field.objects.create(
            user=other, name='Other', geometry={'type': 'Point', 'coordinates': [1, 1]},
        )
        VegetationIndex.objects.create(field=own_field, ndvi=0.5, evi=0.3, date='2026-06-01')
        VegetationIndex.objects.create(field=other_field, ndvi=0.5, evi=0.3, date='2026-06-01')

        headers = {'HTTP_AUTHORIZATION': f'Bearer {token}'}
        resp = self.client.get(f'/api/carbon/{own_field.id}/', **headers)
        self.assertEqual(resp.status_code, 200)
        self.assertEqual(resp.json()['methodology'], 'ndvi_based')
        resp = self.client.get(f'/api/carbon/{other_field.id}/', **headers)
        self.assertEqual(resp.status_code, 404)
        self.assertFalse(CarbonSequestration.objects.filter(field=other_field).exists())
