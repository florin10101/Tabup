require 'json'

package = JSON.parse(File.read(File.join(__dir__, 'package.json')))

Pod::Spec.new do |s|
  s.name = 'TabupLiquidGlass'
  s.version = package['version']
  s.summary = package['description']
  s.license = package['license']
  s.homepage = 'https://tabup.co'
  s.author = package['author']
  s.source = { :git => 'https://tabup.co', :tag => s.version.to_s }
  s.source_files = 'ios/Sources/**/*.{swift,h,m,c,cc,mm,cpp}'
  s.resource_bundles = {
    'TabupLiquidGlass' => ['ios/Sources/LiquidGlassPlugin/assets/*']
  }
  s.ios.deployment_target = '16.0'
  s.dependency 'Capacitor'
  s.swift_version = '5.9'
end
