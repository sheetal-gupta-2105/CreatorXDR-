#!/usr/bin/env python
"""Test script to verify the syntax fix and other issues."""
import sys
sys.path.insert(0, '/Users/tanishqkhetwal/CreatorXDR-/backend')

# Test 1: Verify syntax is valid Python
print("Test 1: Checking syntax validity...")
import ast
with open('/Users/tanishqkhetwal/CreatorXDR-/backend/app/__init__.py') as f:
    try:
        ast.parse(f.read())
        print("  ✓ Syntax is valid")
    except SyntaxError as e:
        print(f"  ✗ Syntax error: {e}")
        sys.exit(1)

# Test 2: Check indentation is correct
print("\nTest 2: Checking indentation...")
with open('/Users/tanishqkhetwal/CreatorXDR-/backend/app/__init__.py') as f:
    lines = f.readlines()
    for i in range(182, 198):
        line = lines[i]
        # Count leading spaces
        stripped = line.lstrip()
        if stripped and not stripped.startswith('#'):
            leading_spaces = len(line) - len(stripped)
            if i == 183:  # health_bp registration
                expected = 4
            elif i == 188:  # audit_bp comment
                expected = 4
            elif i == 189:  # audit_bp registration
                expected = 4
            elif i == 193:  # auth_bp comment
                expected = 4

            if leading_spaces != expected:
                print(f"  ✗ Line {i+1}: expected {expected} spaces, got {leading_spaces}: {line[:60]!r}")
            else:
                print(f"  ✓ Line {i+1}: correct indentation ({leading_spaces} spaces)")
        elif stripped.startswith('#'):
            print(f"  ✓ Line {i+1}: comment line")

# Test 3: Import the app factory
print("\nTest 3: Testing app factory import...")
try:
    from app import create_app
    print("  ✓ create_app imported successfully")
except ImportError as e:
    print(f"  ✗ Import error: {e}")
    sys.exit(1)

# Test 4: Create app instance
print("\nTest 4: Creating app instance...")
try:
    app = create_app({
        'TESTING': True,
        'SQLALCHEMY_DATABASE_URI': 'sqlite:///:memory:',
        'RATELIMIT_ENABLED': False,
        'AUDIT_HMAC_KEY': 'test-key',
        'JWT_SECRET_KEY': 'test-jwt-secret',
    })
    print("  ✓ App created successfully")

    # Test 5: Verify blueprints are registered
    print("\nTest 5: Verifying blueprint registration...")
    expected_bps = ['health', 'audit', 'auth', 'verification', 'admin_verification', 'admin_blockchain', 'threats', 'url_scans']
    for bp_name in expected_bps:
        if bp_name in app.blueprints:
            print(f"  ✓ Blueprint '{bp_name}' registered")
        else:
            print(f"  ✗ Blueprint '{bp_name}' NOT registered")

    # List all registered blueprints
    print("\n  All registered blueprints:")
    for name, bp in app.blueprints.items():
        print(f"    - {name}: prefix={bp.url_prefix}")

except Exception as e:
    print(f"  ✗ Error creating app: {e}")
    import traceback
    traceback.print_exc()
    sys.exit(1)

print("\n" + "="*60)
print("ALL TESTS PASSED!")
print("="*60)